const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const test = require('node:test')
const { compileFunction } = require('node:vm')

function matches(value, condition) {
  if (condition?.or) return condition.or.some(option => matches(value, option))
  if (condition?.in) return condition.in.includes(value)
  if (condition && Object.hasOwn(condition, 'exists')) return (value !== undefined) === condition.exists
  if (condition && Object.hasOwn(condition, 'neq')) return value !== condition.neq
  if (condition && Object.hasOwn(condition, 'gt')) return typeof value === 'number' && value > condition.gt
  return Array.isArray(value) ? value.includes(condition) : value === condition
}

function query(tables, name, filter) {
  let start = 0
  let size = Infinity
  let fields
  const order = []
  const chain = {
    orderBy: (field, direction) => { order.push([field, direction]); return chain },
    skip: count => { start = count; return chain },
    limit: count => { size = count; return chain },
    field: selection => { fields = Object.keys(selection); return chain },
    get: async () => {
      const rows = Object.values(tables[name]).filter(row =>
        Object.entries(filter).every(([key, condition]) => matches(row[key], condition)))
      rows.sort((a, b) => {
        for (const [key, direction] of order) {
          if (a[key] !== b[key]) return (a[key] < b[key] ? -1 : 1) * (direction === 'asc' ? 1 : -1)
        }
        return 0
      })
      const data = rows.slice(start, start + size).map(row => fields
        ? Object.fromEntries(fields.map(key => [key, row[key]])) : row)
      return { data: structuredClone(data) }
    }
  }
  return chain
}

let live
let conflictCount
let queryLog
function source(tables, transactional) {
  return {
    collection(name) {
      return {
        doc: id => ({
          get: async () => ({ data: structuredClone(tables[name][id] ?? null) }),
          update: async fields => Object.assign(tables[name][id], fields)
        }),
        add: async row => {
          assert.ok(row._id)
          assert.equal(tables[name][row._id], undefined)
          tables[name][row._id] = structuredClone(row)
          return { id: row._id }
        },
        where: filter => {
          assert.equal(transactional, false, 'The real transaction API uses single-document operations')
          queryLog.push({ name, filter })
          return query(tables, name, filter)
        }
      }
    }
  }
}

const db = {
  command: {
    in: values => ({ in: values }), eq: value => value, exists: value => ({ exists: value }),
    neq: value => ({ neq: value }), gt: value => ({ gt: value }), or: (...options) => ({ or: options })
  },
  collection: name => source(live, false).collection(name),
  startTransaction: async () => {
    const original = live
    const draft = structuredClone(live)
    return {
      ...source(draft, true),
      commit: async () => {
        if (live !== original) {
          conflictCount++
          throw Object.assign(new Error('WriteConflict'), { code: 112 })
        }
        live = draft
      },
      rollback: async () => {}
    }
  }
}

global.uniCloud = { database: () => db }
const projectPath = '../uniCloud-alipay/cloudfunctions/project/'
const { hash, identifier } = require(projectPath + 'db')
const tasks = require(projectPath + 'tasks')
const entry = require.resolve(projectPath + 'index.obj.js')
const entryRequire = createRequire(entry)
const cloudObject = { exports: {} }
compileFunction(fs.readFileSync(entry, 'utf8'), ['require', 'module'], { filename: entry })(
  name => name === 'uni-id-common' ? { createInstance: () => ({ checkToken: async uid => ({ uid }) }) }
    : entryRequire(name), cloudObject
)

function seed() {
  live = {
    projects: { p: { _id: 'p', name: '实验汇报', dueAt: 9000, revision: 0, createdBy: 'one' } },
    project_members: {}, tasks: {}, task_submissions: {}, notifications: {},
    project_invites: { p: { _id: 'p', codeHash: hash('INVITE'), expiresAt: Date.now() + 60000 } },
    'uni-id-users': { two: { _id: 'two', nickname: '小陈' } }
  }
  for (const [uid, role] of [['one', 'owner'], ['two', 'admin'], ['worker', 'member']]) {
    const _id = identifier('p', uid)
    live.project_members[_id] = { _id, projectId: 'p', uid, role, joinedAt: 1 }
  }
  conflictCount = 0
  queryLog = []
}

function invoke(uid, method, input) {
  return cloudObject.exports[method].call({ getUniIdToken: () => uid, getClientInfo: () => ({}) }, input)
}

function task(id, status, prerequisiteIds = [], dueAt = 1000) {
  live.tasks[id] = {
    _id: id, projectId: 'p', title: id, assigneeUid: 'worker',
    dueAt, status, prerequisiteIds, version: 1, submissionCount: 0
  }
}

test('concurrent approvals retry and only notify once after the last prerequisite passes', async () => {
  seed()
  for (const id of ['A', 'B']) {
    task(id, 'pending_review')
    live.tasks[id].currentSubmissionId = id + '-v1'
    live.task_submissions[id + '-v1'] = {
      _id: id + '-v1', taskId: id, submittedBy: 'worker', reviewStatus: 'pending'
    }
  }
  task('C', 'not_started', ['A', 'B'])
  await Promise.all([
    tasks.reviewSubmission('one', { taskId: 'A', submissionId: 'A-v1', decision: 'approve' }),
    tasks.reviewSubmission('two', { taskId: 'B', submissionId: 'B-v1', decision: 'approve' })
  ])
  assert.ok(conflictCount > 0)
  assert.equal((await tasks.getTask('worker', { taskId: 'C' })).status, 'ready')
  const unlocks = Object.values(live.notifications).filter(row => row.type === 'task_unlocked')
  assert.deepEqual(unlocks.map(row => [row.taskId, row.recipientUid]), [['C', 'worker']])
})

test('task creation replay survives a plan change and rejects a reused key with different content', async () => {
  seed()
  const input = { projectId: 'p', requestId: 'one-attempt', title: '作图', assigneeUid: 'worker',
    dueAt: 1200, deliverable: '结果图', acceptanceCriteria: '标注单位' }
  const first = await tasks.createTask('one', input)
  await tasks.updateTaskPlan('one', { taskId: first.taskId, version: 1, changes: { dueAt: 1500 } })
  const replay = await tasks.createTask('one', input)
  assert.equal(replay.taskId, first.taskId)
  assert.equal(replay.dueAt, 1500)
  assert.equal(Object.keys(live.tasks).length, 1)
  assert.equal(Object.values(live.notifications).filter(row => row.type === 'task_assigned').length, 1)
  await assert.rejects(tasks.createTask('one', { ...input, title: '其他任务' }), { code: 'REQUEST_CONFLICT' })
})

test('project deadline may be cleared, omitted on edit, and set only if published tasks fit', async () => {
  seed()
  const created = await invoke('one', 'createProject', { requestId: 'optional-deadline', name: '实验', goal: '汇报' })
  assert.equal(created.errCode, 0)
  assert.equal(created.data.dueAt, null)
  live.projects.p.startedAt = 100
  const fields = { projectId: 'p', name: '实验', goal: '汇报' }
  assert.equal((await invoke('one', 'updateProject', fields)).data.dueAt, 9000)
  assert.equal((await invoke('one', 'updateProject', { ...fields, dueAt: null })).data.dueAt, null)
  const published = await invoke('one', 'createTask', {
    projectId: 'p', requestId: 'late', title: '作图', assigneeUid: 'worker',
    deliverable: '结果图', acceptanceCriteria: '标注单位', dueAt: 12000
  })
  assert.equal(published.errCode, 0)
  task('draft', 'draft', [], 15000)
  const conflict = await invoke('one', 'updateProject', { ...fields, dueAt: 11000 })
  assert.equal(conflict.errCode, 'DEADLINE_CONFLICT')
  assert.deepEqual(conflict.data.tasks.map(row => row.taskId), [published.data.taskId])
  assert.equal(live.projects.p.dueAt, null)
  assert.equal((await invoke('one', 'updateProject', { ...fields, dueAt: 12000 })).data.dueAt, 12000)
})

test('drafts are private to managers and concurrent publishing only assigns once', async () => {
  seed()
  const input = { projectId: 'p', requestId: 'draft-1', title: '初稿', draft: true }
  const created = await invoke('two', 'createTask', input)
  assert.equal(created.errCode, 0)
  const { taskId } = created.data
  assert.equal(created.data.status, 'draft')
  assert.equal((await invoke('two', 'createTask', input)).data.taskId, taskId)
  assert.deepEqual((await tasks.listProjectTasks('one', { projectId: 'p' })).items, [])
  assert.equal((await tasks.listProjectTasks('two', { projectId: 'p', includeDrafts: true })).items[0].taskId, taskId)
  assert.equal((await invoke('worker', 'listProjectTasks', { projectId: 'p', includeDrafts: true })).errCode, 'FORBIDDEN')
  assert.equal((await invoke('worker', 'getTask', { taskId })).errCode, 'FORBIDDEN')
  assert.equal((await tasks.getProjectProgress('one', { projectId: 'p' })).total, 0)
  assert.equal((await invoke('two', 'publishTask', { taskId, version: 1 })).errCode, 'INVALID_INPUT')

  task('before', 'draft')
  const changes = { title: '定稿', assigneeUid: 'worker', dueAt: 3000, deliverable: '图', acceptanceCriteria: '标注单位' }
  const edited = await tasks.updateTaskPlan('two', { taskId, version: 1, changes: { ...changes, prerequisiteIds: ['before'] } })
  assert.equal(edited.version, 2)
  assert.deepEqual(Object.values(live.notifications), [])
  const blocked = await invoke('two', 'publishTask', { taskId, version: 2 })
  assert.equal(blocked.errCode, 'PREREQUISITES_UNPUBLISHED')
  assert.deepEqual(blocked.data.blockingTaskIds, ['before'])
  const ready = await tasks.updateTaskPlan('two', { taskId, version: 2, changes: { prerequisiteIds: [] } })
  const results = await Promise.all(['one', 'two'].map(uid => invoke(uid, 'publishTask', { taskId, version: ready.version })))
  assert.deepEqual(results.map(result => result.errCode).sort(), [0, 'VERSION_CONFLICT'])
  assert.equal((await tasks.getTask('worker', { taskId })).status, 'ready')
  assert.equal((await tasks.listMyTasks('worker', {})).items[0].taskId, taskId)
  assert.deepEqual(Object.values(live.notifications).map(row => [row.type, row.recipientUid]), [['task_assigned', 'worker']])
})

test('withdrawal preserves versions and restores both possible pre-submission statuses', async () => {
  seed()
  task('A', 'in_progress')
  const input = { taskId: 'A', summary: '结果', url: 'https://example.com/result' }
  const first = await tasks.submitTask('worker', { ...input, requestId: 'first' })
  const target = { taskId: 'A', submissionId: first.submissionId }
  assert.equal((await invoke('one', 'withdrawSubmission', target)).errCode, 'FORBIDDEN')
  assert.equal((await tasks.withdrawSubmission('worker', target)).submission.reviewStatus, 'withdrawn')
  assert.equal(live.tasks.A.status, 'in_progress')
  assert.equal(live.tasks.A.currentSubmissionId, null)
  assert.equal((await tasks.listPendingReviews('one', { projectId: 'p' })).items.length, 0)

  const second = await tasks.submitTask('worker', { ...input, requestId: 'second' })
  await tasks.reviewSubmission('two', { taskId: 'A', submissionId: second.submissionId, decision: 'return', comment: '缺单位' })
  const third = await tasks.submitTask('worker', { ...input, requestId: 'third' })
  await tasks.withdrawSubmission('worker', target)
  assert.equal(live.tasks.A.currentSubmissionId, third.submissionId)
  await tasks.withdrawSubmission('worker', { taskId: 'A', submissionId: third.submissionId })
  assert.equal(live.tasks.A.status, 'changes_requested')
  const fourth = await tasks.submitTask('worker', { ...input, requestId: 'fourth' })
  assert.equal(fourth.versionNo, 4)
  const finalTarget = { taskId: 'A', submissionId: fourth.submissionId }
  await tasks.reviewSubmission('two', { ...finalTarget, decision: 'approve' })
  assert.equal((await invoke('worker', 'withdrawSubmission', finalTarget)).errCode, 'REVIEW_CONFLICT')
  const history = await tasks.listSubmissions('worker', { taskId: 'A' })
  assert.deepEqual(history.items.map(row => row.reviewStatus), ['approved', 'withdrawn', 'returned', 'withdrawn'])
})

test('a legacy pending resubmission can be withdrawn and restores changes requested', async () => {
  seed()
  task('A', 'pending_review')
  live.tasks.A.currentSubmissionId = 'legacy'
  live.task_submissions.legacy = { _id: 'legacy', taskId: 'A', versionNo: 2, submittedBy: 'worker', reviewStatus: 'pending' }
  await tasks.withdrawSubmission('worker', { taskId: 'A', submissionId: 'legacy' })
  assert.equal(live.tasks.A.status, 'changes_requested')
  assert.equal(live.task_submissions.legacy.reviewStatus, 'withdrawn')
})

test('review and withdrawal of the same version cannot both succeed', async () => {
  for (const first of ['review', 'withdraw']) {
    seed()
    task('A', 'in_progress')
    const { submissionId } = await tasks.submitTask('worker', {
      taskId: 'A', requestId: 'concurrent-result', summary: '结果', url: 'https://example.com/result'
    })
    const target = { taskId: 'A', submissionId }
    const actions = {
      review: () => invoke('two', 'reviewSubmission', { ...target, decision: 'approve' }),
      withdraw: () => invoke('worker', 'withdrawSubmission', target)
    }
    const second = first === 'review' ? 'withdraw' : 'review'
    const outcomes = await Promise.all([actions[first](), actions[second]()])
    assert.deepEqual(outcomes.map(result => result.errCode).sort(), [0, 'REVIEW_CONFLICT'])
    const reviewWon = outcomes[first === 'review' ? 0 : 1].errCode === 0
    assert.equal(live.task_submissions[submissionId].reviewStatus, reviewWon ? 'approved' : 'withdrawn')
    assert.equal(live.tasks.A.status, reviewWon ? 'approved' : 'in_progress')
    assert.equal(live.tasks.A.currentSubmissionId, reviewWon ? submissionId : null)
    assert.ok(conflictCount > 0)
  }
})

test('concurrent dependency edits cannot create a cycle across two tasks', async () => {
  seed()
  task('A', 'not_started')
  task('B', 'not_started')
  const outcomes = await Promise.all([
    invoke('one', 'updateTaskPlan', { taskId: 'A', version: 1, changes: { prerequisiteIds: ['B'] } }),
    invoke('two', 'updateTaskPlan', { taskId: 'B', version: 1, changes: { prerequisiteIds: ['A'] } })
  ])
  assert.deepEqual(outcomes.map(result => result.errCode).sort(), [0, 'DEPENDENCY_CYCLE'])
  const failure = outcomes.find(result => result.errCode === 'DEPENDENCY_CYCLE')
  assert.equal(failure.data.cycle.length, 3)
  assert.equal(failure.data.cycle[0], failure.data.cycle[2])
  assert.equal(live.tasks.A.prerequisiteIds.length + live.tasks.B.prerequisiteIds.length, 1)
})

test('scheduled tasks require both the planned start and approved prerequisites', async () => {
  seed()
  const now = Date.now()
  live.projects.p.dueAt = now + 3600000
  const draft = await tasks.createTask('one', {
    projectId: 'p', requestId: 'scheduled', title: '准备汇报', draft: true,
    assigneeUid: 'worker', dueAt: now + 1800000, plannedStartAt: now + 900000,
    deliverable: '汇报提纲', acceptanceCriteria: '写明分工', prerequisiteIds: []
  })
  const { taskId } = draft
  const published = await tasks.publishTask('one', { taskId, version: draft.version })
  assert.equal(published.status, 'scheduled')
  assert.equal((await tasks.listProjectTasks('worker', { projectId: 'p', status: 'scheduled' })).items[0].taskId, taskId)
  const tooEarly = await invoke('worker', 'startTask', { taskId })
  assert.equal(tooEarly.errCode, 'START_TIME_PENDING')
  assert.equal(tooEarly.data.plannedStartAt, published.plannedStartAt)
  assert.equal(live.tasks[taskId].status, 'not_started')

  task('A', 'not_started')
  const version = published.version
  assert.equal((await invoke('one', 'updateTaskPlan', {
    taskId, version, changes: { dueAt: published.plannedStartAt }
  })).errCode, 'INVALID_INPUT')
  const updated = await tasks.updateTaskPlan('one', {
    taskId, version, changes: { plannedStartAt: now - 100, prerequisiteIds: ['A'] }
  })
  assert.equal(updated.status, 'waiting')
  assert.equal((await invoke('worker', 'startTask', { taskId })).errCode, 'PREREQUISITES_PENDING')
  const ready = await tasks.updateTaskPlan('one', {
    taskId, version: updated.version, changes: { prerequisiteIds: [] }
  })
  assert.equal(ready.status, 'ready')
  assert.equal((await tasks.startTask('worker', { taskId })).status, 'in_progress')
})

test('a named reviewer must be a manager and can only review submissions from someone else', async () => {
  seed()
  const input = {
    projectId: 'p', requestId: 'reviewer', title: '整理资料', assigneeUid: 'worker',
    dueAt: 1200, deliverable: '资料', acceptanceCriteria: '列清来源'
  }
  assert.equal((await invoke('one', 'createTask', { ...input, reviewerUid: 'worker' })).errCode, 'INVALID_INPUT')
  assert.equal((await invoke('one', 'createTask', { ...input, assigneeUid: 'one', reviewerUid: 'worker' })).errCode, 'FORBIDDEN')
  const { taskId } = await tasks.createTask('one', { ...input, reviewerUid: 'two' })
  await tasks.startTask('worker', { taskId })
  const { submissionId } = await tasks.submitTask('worker', {
    taskId, requestId: 'result', summary: '结果', url: 'https://example.com/result'
  })
  const approval = { taskId, submissionId, decision: 'approve' }
  const queue = await tasks.listPendingReviews('one', { projectId: 'p' })
  assert.equal(queue.items[0].effectiveReviewerUid, 'two')
  assert.equal(queue.items[0].canReview, false)
  assert.equal((await tasks.getTask('two', { taskId })).canReview, true)
  assert.equal((await invoke('one', 'reviewSubmission', approval)).errCode, 'FORBIDDEN')
  assert.equal((await invoke('worker', 'updateTaskPlan', {
    taskId, version: live.tasks[taskId].version, changes: { reviewerUid: 'one' }
  })).errCode, 'FORBIDDEN')
  await tasks.updateTaskPlan('one', {
    taskId, version: live.tasks[taskId].version, changes: { reviewerUid: 'one' }
  })
  assert.equal((await invoke('two', 'reviewSubmission', approval)).errCode, 'FORBIDDEN')
  assert.equal((await tasks.reviewSubmission('one', approval)).status, 'approved')
})

test('demoting a named reviewer restores default review without reopening self-review', async () => {
  seed()
  task('A', 'pending_review')
  Object.assign(live.tasks.A, { currentSubmissionId: 'result', assigneeUid: 'one', reviewerUid: 'two' })
  live.task_submissions.result = { _id: 'result', taskId: 'A', submittedBy: 'one', reviewStatus: 'pending' }
  const approval = { taskId: 'A', submissionId: 'result', decision: 'approve' }
  assert.equal((await invoke('one', 'setMemberRole', { projectId: 'p', uid: 'two', role: 'member' })).errCode, 0)
  const view = await tasks.getTask('one', { taskId: 'A' })
  assert.equal(view.effectiveReviewerUid, null)
  assert.equal(view.canReview, false)
  assert.equal((await invoke('one', 'reviewSubmission', approval)).errCode, 'FORBIDDEN')
  assert.equal((await invoke('one', 'setMemberRole', { projectId: 'p', uid: 'worker', role: 'admin' })).errCode, 0)
  assert.equal((await tasks.getTask('worker', { taskId: 'A' })).canReview, true)
  assert.equal((await tasks.reviewSubmission('worker', approval)).status, 'approved')
})

test('a reviewer list is validated and creation retries ignore list order', async () => {
  seed()
  const input = {
    projectId: 'p', requestId: 'reviewer-list', title: '整理资料', assigneeUid: 'worker',
    dueAt: 1200, deliverable: '资料', acceptanceCriteria: '列清来源'
  }
  for (const reviewerUids of [null, 'two', ['two', ' two '], ['one', 'worker']]) {
    assert.equal((await invoke('one', 'createTask', { ...input, reviewerUids })).errCode, 'INVALID_INPUT')
  }
  assert.equal((await invoke('one', 'createTask', { ...input, reviewerUids: ['two'], reviewerUid: 'two' })).errCode, 'INVALID_INPUT')
  assert.equal((await invoke('one', 'createTask', { ...input, reviewerUids: ['one', 'other-project-member'] })).errCode, 'FORBIDDEN')
  const created = await tasks.createTask('one', { ...input, reviewerUids: ['two', 'one'] })
  assert.deepEqual(created.reviewerUids, ['one', 'two'])
  const replay = await tasks.createTask('one', { ...input, reviewerUids: ['one', 'two'] })
  assert.equal(replay.taskId, created.taskId)
  assert.equal((await invoke('one', 'createTask', { ...input, reviewerUids: ['two'] })).errCode, 'REQUEST_CONFLICT')
  assert.equal((await invoke('one', 'updateTaskPlan', {
    taskId: created.taskId, version: created.version, changes: { assigneeUid: 'two' }
  })).errCode, 'INVALID_INPUT')
  const assigned = await tasks.updateTaskPlan('one', {
    taskId: created.taskId, version: created.version, changes: { assigneeUid: 'two', reviewerUids: ['one'] }
  })
  assert.deepEqual(assigned.reviewerUids, ['one'])
  assert.equal(assigned.assigneeUid, 'two')
})

test('legacy reviewer data and create retries still work after explicitly clearing the list', async () => {
  seed()
  const fields = { title: '旧任务', deliverable: '结果', acceptanceCriteria: '核对' }
  const input = { projectId: 'p', requestId: 'legacy', ...fields, assigneeUid: 'worker', dueAt: 1200, reviewerUid: 'two' }
  const taskId = identifier('createTask', 'p', 'one', input.requestId)
  task(taskId, 'not_started', [], 1200)
  Object.assign(live.tasks[taskId], fields, {
    reviewerUid: 'two',
    createFingerprint: hash(JSON.stringify([{ ...fields, reviewerUid: 'two' }, 'worker', 1200, []]))
  })
  assert.deepEqual((await tasks.createTask('one', input)).reviewerUids, ['two'])
  await tasks.startTask('worker', { taskId })
  const { submissionId } = await tasks.submitTask('worker', {
    taskId, requestId: 'result', summary: '结果', url: 'https://example.com/result'
  })
  const before = await tasks.getTask('one', { taskId })
  assert.deepEqual(before.effectiveReviewerUids, ['two'])
  assert.equal(before.canReview, false)
  const changed = await tasks.updateTaskPlan('one', { taskId, version: before.version, changes: { reviewerUids: [] } })
  assert.deepEqual(changed.reviewerUids, [])
  assert.equal(changed.reviewerUid, null)
  assert.deepEqual((await tasks.createTask('one', input)).reviewerUids, [])
  const after = await tasks.getTask('one', { taskId })
  assert.deepEqual(after.effectiveReviewerUids, [])
  assert.equal(after.canReview, true)
  assert.equal((await tasks.reviewSubmission('one', { taskId, submissionId, decision: 'approve' })).status, 'approved')
})

test('an active reviewer remains assigned after another loses access and only one review wins', async () => {
  seed()
  task('A', 'in_progress')
  live.tasks.A.reviewerUids = ['one', 'two']
  const extra = identifier('p', 'extra')
  live.project_members[extra] = { _id: extra, uid: 'extra', projectId: 'p', role: 'admin' }
  const { submissionId } = await tasks.submitTask('worker', {
    taskId: 'A', requestId: 'result', summary: '结果', url: 'https://example.com/result'
  })
  const target = { taskId: 'A', submissionId }
  assert.deepEqual((await tasks.getTask('two', { taskId: 'A' })).effectiveReviewerUids, ['one', 'two'])
  assert.equal((await invoke('one', 'setMemberRole', { projectId: 'p', uid: 'two', role: 'member' })).errCode, 0)
  const blocked = await invoke('extra', 'reviewSubmission', { ...target, decision: 'approve' })
  assert.equal(blocked.errCode, 'FORBIDDEN')
  assert.deepEqual(blocked.data.reviewerUids, ['one'])
  assert.equal((await tasks.getTask('one', { taskId: 'A' })).canReview, true)
  await tasks.updateTaskPlan('one', {
    taskId: 'A', version: live.tasks.A.version, changes: { reviewerUids: ['one', 'extra'] }
  })
  assert.equal((await tasks.listPendingReviews('extra', { projectId: 'p' })).items[0].canReview, true)
  const results = await Promise.all([
    invoke('one', 'reviewSubmission', { ...target, decision: 'approve' }),
    invoke('extra', 'reviewSubmission', { ...target, decision: 'return', comment: '补图' })
  ])
  assert.deepEqual(results.map(result => result.errCode).sort(), [0, 'REVIEW_CONFLICT'])
  assert.ok(conflictCount > 0)
  const outcome = results.find(result => result.errCode === 0).data
  assert.equal(live.task_submissions[submissionId].reviewedBy, outcome.submission.reviewedBy)
  assert.equal(live.tasks.A.status, outcome.status)
})

function reviewedTask(id, status = 'approved', prerequisiteIds = []) {
  task(id, status, prerequisiteIds)
  const submissionId = id + '-v1'
  Object.assign(live.tasks[id], { currentSubmissionId: submissionId, submissionCount: 1, pendingSince: 1 })
  live.task_submissions[submissionId] = {
    _id: submissionId, taskId: id, versionNo: 1, submittedBy: 'worker',
    reviewStatus: status === 'pending_review' ? 'pending' : 'approved',
    ...(status === 'approved' ? { reviewedBy: 'two', reviewedAt: 1, reviewComment: '原验收意见' } : {})
  }
}

function confirmChange(uid, input, preview) {
  return invoke(uid, 'confirmReviewChange', { ...input, revision: preview.revision, confirmation: preview.confirmation })
}

test('preserve keeps downstream approvals valid and leaves their successors available', async () => {
  seed()
  reviewedTask('A')
  reviewedTask('B', 'approved', ['A'])
  task('C', 'not_started', ['B'])
  const edit = { taskId: 'B', action: 'update_review_basis', reason: '细化验收要求', changes: {
    acceptanceCriteria: '保留原验收，补充要求说明'
  } }
  const editPreview = await tasks.previewReviewChange('two', edit)
  assert.equal(editPreview.impacts[0].toStatus, 'approved')
  assert.equal((await confirmChange('two', edit, editPreview)).errCode, 0)
  assert.equal(live.tasks.B.acceptanceCriteria, edit.changes.acceptanceCriteria)
  const input = { taskId: 'A', action: 'revoke_acceptance', reason: '上游重新测量' }
  assert.equal((await tasks.getTask('worker', { taskId: 'C' })).status, 'ready')
  const preview = await tasks.previewReviewChange('two', input)
  assert.equal(preview.recheckPolicy, 'preserve')
  assert.deepEqual(preview.impacts.map(row => [row.taskId, row.toStatus]), [['A', 'changes_requested'], ['B', 'approved']])
  assert.equal((await confirmChange('two', input, preview)).errCode, 0)
  assert.equal(live.tasks.B.status, 'approved')
  assert.equal((await tasks.getTask('worker', { taskId: 'C' })).status, 'ready')
  assert.equal(live.task_submissions['A-v1'].reviewStatus, 'approved')
  assert.equal(live.task_submissions['A-v1'].reviewHistory[0].action, 'revoke_acceptance')
})

test('a pending version sent to recheck can be withdrawn only with the current task version', async () => {
  seed()
  reviewedTask('A', 'pending_review')
  const input = { taskId: 'A', action: 'update_review_basis', reason: '调整要求', changes: {
    acceptanceCriteria: '注明取样时间'
  } }
  const preview = await tasks.previewReviewChange('two', input)
  assert.equal((await confirmChange('two', input, preview)).errCode, 0)
  const target = { taskId: 'A', submissionId: 'A-v1' }
  assert.equal((await invoke('worker', 'withdrawSubmission', { ...target, version: 1 })).errCode, 'REVIEW_CONFLICT')
  assert.equal((await invoke('worker', 'withdrawSubmission', { ...target, version: live.tasks.A.version })).errCode, 0)
  assert.equal(live.tasks.A.status, 'in_progress')
  assert.equal(live.tasks.A.recheck, null)
  assert.equal(live.task_submissions['A-v1'].reviewStatus, 'withdrawn')
  assert.equal(live.task_submissions['A-v1'].reviewHistory[0].reason, '调整要求')
})

test('automatic recheck follows approved successors and waits for replacement prerequisites', async () => {
  seed()
  live.projects.p.recheckPolicy = 'automatic'
  reviewedTask('A')
  reviewedTask('B', 'approved', ['A'])
  reviewedTask('C', 'pending_review', ['B'])
  task('D', 'not_started', ['B'])
  task('E', 'in_progress', ['A'])
  const input = { taskId: 'A', action: 'revoke_acceptance', reason: '修订测量' }
  const preview = await tasks.previewReviewChange('two', input)
  assert.ok(preview.impacts.some(row => row.taskId === 'D' && row.toStatus === 'waiting'))
  assert.equal((await confirmChange('two', input, preview)).errCode, 0)
  assert.equal(live.tasks.B.status, 'recheck')
  assert.equal(live.tasks.C.status, 'recheck')
  assert.equal(live.tasks.D.status, 'not_started')
  assert.equal(live.tasks.E.version, 1)
  assert.equal((await tasks.getProjectProgress('one', { projectId: 'p' })).approved, 0)
  assert.equal((await tasks.listPendingReviews('two', { projectId: 'p' })).items.find(row => row.taskId === 'B').canReview, false)
  assert.equal((await invoke('worker', 'leaveProject', { projectId: 'p' })).errCode, 'MEMBER_HAS_UNFINISHED_TASKS')
  const recheck = { taskId: 'B', submissionId: 'B-v1', version: live.tasks.B.version, decision: 'approve' }
  assert.equal((await invoke('two', 'reviewSubmission', recheck)).errCode, 'PREREQUISITES_PENDING')
  assert.equal((await invoke('worker', 'submitTask', {
    taskId: 'E', requestId: 'blocked', summary: '结果', url: 'https://example.com'
  })).errCode, 'PREREQUISITES_PENDING')
  const fresh = await tasks.submitTask('worker', {
    taskId: 'A', requestId: 'replacement', summary: '修订结果', url: 'https://example.com'
  })
  assert.equal(fresh.versionNo, 2)
  await tasks.reviewSubmission('one', { taskId: 'A', submissionId: fresh.submissionId, decision: 'approve' })
  const outcomes = await Promise.all(['one', 'two'].map(uid => invoke(uid, 'reviewSubmission', recheck)))
  assert.deepEqual(outcomes.map(row => row.errCode).sort(), [0, 'REVIEW_CONFLICT'])
  assert.deepEqual(live.task_submissions['B-v1'].reviewHistory.map(row => row.action),
    ['original_review', 'revoke_acceptance', 'recheck'])
  assert.equal(live.task_submissions['B-v1'].reviewHistory[0].comment, '原验收意见')
  assert.equal((await tasks.getTask('worker', { taskId: 'D' })).status, 'ready')
  assert.equal((await tasks.getTask('two', { taskId: 'C' })).canReview, true)
})

test('owner confirmation binds the project revision and proposed fields, with no partial writes', async () => {
  seed()
  reviewedTask('A')
  reviewedTask('B', 'approved', ['A'])
  task('P', 'not_started')
  assert.equal((await invoke('two', 'setRecheckPolicy', { projectId: 'p', recheckPolicy: 'automatic' })).errCode, 'FORBIDDEN')
  assert.equal((await invoke('one', 'setRecheckPolicy', { projectId: 'p', recheckPolicy: 'owner_confirmation' })).errCode, 0)
  const input = { taskId: 'A', action: 'update_review_basis', reason: '调整验收', changes: {
    acceptanceCriteria: '核对误差', prerequisiteIds: ['P']
  } }
  const preview = await tasks.previewReviewChange('two', input)
  assert.equal(preview.canConfirm, false)
  assert.equal((await confirmChange('two', input, preview)).errCode, 'OWNER_CONFIRMATION_REQUIRED')
  assert.equal((await confirmChange('one', { ...input, reason: '另一项变更' }, preview)).errCode, 'RECHECK_PREVIEW_STALE')
  assert.equal((await invoke('one', 'previewReviewChange', {
    ...input, changes: { prerequisiteIds: ['B'] }
  })).errCode, 'DEPENDENCY_CYCLE')
  await tasks.updateTaskPlan('one', { taskId: 'P', version: 1, changes: { dueAt: 2000 } })
  assert.equal((await confirmChange('one', input, preview)).errCode, 'RECHECK_PREVIEW_STALE')
  const latest = await tasks.previewReviewChange('one', input)
  delete live.task_submissions['B-v1']
  assert.equal((await confirmChange('one', input, latest)).errCode, 'REVIEW_CONFLICT')
  assert.equal(live.tasks.A.status, 'approved')
  assert.equal(live.task_submissions['A-v1'].reviewHistory, undefined)
  assert.deepEqual(Object.values(live.notifications).map(item => item.type), ['deadline_changed'])
  live.task_submissions['B-v1'] = { _id: 'B-v1', taskId: 'B', submittedBy: 'worker', reviewStatus: 'approved' }
  assert.equal((await confirmChange('one', input, latest)).errCode, 0)
  assert.equal(live.tasks.A.acceptanceCriteria, '核对误差')
  assert.deepEqual(live.tasks.A.prerequisiteIds, ['P'])
  assert.equal(live.tasks.A.status, 'recheck')
  assert.equal(live.tasks.B.status, 'recheck')
})

test('task pages query only one page and load its prerequisite status across the page boundary', async () => {
  seed()
  task('A', 'not_started', ['Z'], 1000)
  for (let index = 0; index < 59; index++) task('item-' + index, 'not_started', [], 1100 + index)
  task('Z', 'approved', [], 2000)
  const first = await tasks.listProjectTasks('worker', { projectId: 'p' })
  assert.equal(first.items.length, 50)
  assert.equal(first.items[0].status, 'ready')
  const next = await tasks.listProjectTasks('worker', { projectId: 'p', offset: first.nextOffset, revision: first.revision })
  assert.equal(next.items.length, 11)
  assert.equal(next.nextOffset, null)
  assert.equal(queryLog.length, 3)
  live.projects.p.revision++
  await assert.rejects(tasks.listProjectTasks('worker', { projectId: 'p', offset: 50, revision: first.revision }),
    { code: 'TASK_LIST_CHANGED' })
})

test('old notifications gain project and task names and remain readable when a reference is missing', async () => {
  seed()
  task('作图', 'not_started')
  for (const [id, taskId, recipientUid] of [['n1', '作图', 'worker'], ['n2', 'missing', 'worker'], ['n3', '作图', 'one']]) {
    live.notifications[id] = { _id: id, projectId: 'p', taskId, recipientUid, createdAt: 1 }
  }
  const response = await cloudObject.exports.listMyNotifications.call({
    getUniIdToken: () => 'worker', getClientInfo: () => ({})
  })
  assert.equal(response.errCode, 0)
  assert.deepEqual(response.data.items.map(row => [row.notificationId, row.projectName, row.taskTitle]),
    [['n1', '实验汇报', '作图'], ['n2', '实验汇报', null]])
})

test('registration permits users while protecting the administrator initialization path', () => {
  const { beforeRegister } = require('../uni_modules/uni-config-center/uniCloud/cloudfunctions/common/uni-config-center/uni-id/hooks')
  const ordinary = { username: 'example', register_env: {} }
  const managed = { username: 'example', role: ['admin'] }
  assert.equal(beforeRegister({ userRecord: ordinary }), ordinary)
  assert.equal(beforeRegister({ userRecord: managed }), managed)
  assert.throws(() => beforeRegister({ userRecord: { ...ordinary, role: ['admin'] } }),
    { errCode: 'uni-id-permission-error' })
})

test('the client discards old pages and starts again on a revision mismatch', async () => {
  const read = fs.readFileSync(require.resolve('../services/project.js'), 'utf8')
  const { listAll } = await import('data:text/javascript;base64,' + Buffer.from(read).toString('base64'))
  const requests = []
  uniCloud.importObject = () => ({
    async listProjectTasks(input) {
      requests.push([input.offset, input.revision])
      if (requests.length === 1) return { errCode: 0, data: { items: ['old'], nextOffset: 50, revision: 1 } }
      if (requests.length === 2) return { errCode: 'TASK_LIST_CHANGED' }
      const final = input.offset === 50
      return { errCode: 0, data: { items: [final ? 'second' : 'first'], nextOffset: final ? null : 50, revision: 2 } }
    }
  })
  assert.deepEqual(await listAll('listProjectTasks', { projectId: 'p' }), ['first', 'second'])
  assert.deepEqual(requests, [[0, undefined], [50, 1], [0, undefined], [50, 2]])
})

test('transfer atomically changes the owner and revokes the previous owner privileges', async () => {
  seed()
  const blocked = await invoke('one', 'leaveProject', { projectId: 'p' })
  assert.equal(blocked.errCode, 'OWNER_TRANSFER_REQUIRED')
  assert.equal(blocked.errMsg, '组长请先转让项目')
  assert.equal((await invoke('two', 'transferProjectOwner', { projectId: 'p', uid: 'worker' })).errCode, 'FORBIDDEN')
  assert.equal((await invoke('one', 'transferProjectOwner', { projectId: 'p', uid: 'two' })).errCode, 0)
  assert.deepEqual(Object.values(live.project_members).filter(row => row.role === 'owner').map(row => row.uid), ['two'])
  assert.equal((await invoke('one', 'getProject', { projectId: 'p' })).data.role, 'member')
  assert.equal((await invoke('one', 'setMemberRole', { projectId: 'p', uid: 'worker', role: 'admin' })).errCode, 'FORBIDDEN')
  assert.equal(live.projects.p.createdBy, 'one')
  const departed = await invoke('one', 'leaveProject', { projectId: 'p' })
  assert.equal(departed.errCode, 0)
  assert.equal(departed.data.status, 'left')
  assert.equal(departed.data.lastDeparture.role, 'member')
})

test('an assigned task must be handed off or approved before its assignee leaves', async () => {
  seed()
  task('T', 'pending_review')
  live.tasks.T.currentSubmissionId = 'T-v1'
  live.task_submissions['T-v1'] = {
    _id: 'T-v1', taskId: 'T', submittedBy: 'worker', reviewStatus: 'pending', versionNo: 1
  }
  const handoff = { taskId: 'T', assigneeUid: 'two', version: 1 }
  const blocked = await invoke('worker', 'leaveProject', { projectId: 'p' })
  assert.equal(blocked.errCode, 'MEMBER_HAS_UNFINISHED_TASKS')
  assert.equal(blocked.errMsg, '请先完成审核或交接未通过的任务')
  assert.deepEqual(blocked.data.tasks, [{ taskId: 'T', title: 'T', status: 'pending_review' }])
  assert.equal((await invoke('one', 'handoffTask', handoff)).errCode, 'TASK_LOCKED')
  assert.equal((await invoke('one', 'reviewSubmission', {
    taskId: 'T', submissionId: 'T-v1', decision: 'return', comment: '补充数据'
  })).errCode, 0)
  assert.equal((await invoke('one', 'handoffTask', handoff)).errCode, 'VERSION_CONFLICT')
  assert.equal((await invoke('two', 'handoffTask', { ...handoff, version: 2 })).errCode, 'FORBIDDEN')
  const changed = await invoke('one', 'handoffTask', { ...handoff, version: 2 })
  assert.equal(changed.data.assigneeUid, 'two')
  assert.equal(changed.data.status, 'changes_requested')
  assert.equal((await invoke('worker', 'leaveProject', { projectId: 'p' })).errCode, 0)
  assert.equal((await invoke('two', 'listSubmissions', { taskId: 'T' })).data.items[0].submittedBy, 'worker')
  assert.equal((await invoke('worker', 'getTask', { taskId: 'T' })).errCode, 'FORBIDDEN')
})

test('removal retains history and blocks the old invitation until the owner allows rejoining', async () => {
  seed()
  const projectId = 'p'
  const target = { projectId, uid: 'two' }
  const code = 'invite'
  assert.equal((await invoke('worker', 'removeProjectMember', target)).errCode, 'FORBIDDEN')
  const removed = await invoke('one', 'removeProjectMember', target)
  assert.equal(removed.data.status, 'removed')
  assert.equal(removed.data.lastDeparture.by, 'one')
  assert.equal(removed.data.lastDeparture.role, 'admin')
  assert.equal((await invoke('two', 'listMyProjects', {})).data.items.length, 0)
  assert.equal((await invoke('two', 'joinProject', { code })).errCode, 'REJOIN_BLOCKED')
  assert.equal((await invoke('worker', 'listMemberHistory', { projectId })).errCode, 'FORBIDDEN')
  const active = await invoke('worker', 'listMembers', { projectId })
  assert.deepEqual(active.data.items.map(row => row.uid).sort(), ['one', 'worker'])
  const all = await invoke('worker', 'listMembers', { projectId, includeFormer: true })
  const former = all.data.items.find(row => row.uid === 'two')
  assert.equal(former.nickname, '小陈')
  assert.equal(former.status, 'removed')
  assert.equal(former.lastDeparture, undefined)
  assert.equal((await invoke('one', 'allowMemberRejoin', target)).errCode, 0)
  assert.equal((await invoke('two', 'getProject', { projectId })).errCode, 'FORBIDDEN')
  assert.equal((await invoke('two', 'joinProject', { code })).data.role, 'member')
  const history = await invoke('one', 'listMemberHistory', { projectId })
  assert.deepEqual(history.data.items.map(row => [row.uid, row.status, row.lastDeparture.status]), [['two', 'active', 'removed']])
  assert.equal((await invoke('two', 'leaveProject', { projectId })).data.lastDeparture.by, 'two')
  assert.equal((await invoke('two', 'joinProject', { code })).data.role, 'member')
  assert.equal(Object.keys(live.project_members).length, 3)
})

test('leaving and concurrent assignment cannot leave a task assigned to a former member', async () => {
  const create = { projectId: 'p', requestId: 'one-attempt', title: '作图', assigneeUid: 'worker',
    dueAt: 1200, deliverable: '结果图', acceptanceCriteria: '标注单位' }
  for (const first of ['leaveProject', 'createTask']) {
    seed()
    const actions = {
      leaveProject: () => invoke('worker', 'leaveProject', { projectId: 'p' }),
      createTask: () => invoke('one', 'createTask', create)
    }
    const second = first === 'leaveProject' ? 'createTask' : 'leaveProject'
    const results = await Promise.all([actions[first](), actions[second]()])
    const codes = results.map(result => result.errCode)
    const left = live.project_members[identifier('p', 'worker')].status === 'left'
    assert.equal(Object.keys(live.tasks).length, left ? 0 : 1)
    assert.ok(codes.includes(0))
    assert.ok(codes.includes(left ? 'FORBIDDEN' : 'MEMBER_HAS_UNFINISHED_TASKS'))
  }
})

test('former members cannot read or mark old project notifications', async () => {
  seed()
  live.notifications.n = { _id: 'n', projectId: 'p', taskId: 'T', recipientUid: 'worker' }
  await invoke('worker', 'leaveProject', { projectId: 'p' })
  assert.deepEqual((await invoke('worker', 'listMyNotifications', {})).data.items, [])
  assert.equal((await invoke('worker', 'markRead', { notificationId: 'n' })).errCode, 'FORBIDDEN')
  assert.ok(live.notifications.n)
})
