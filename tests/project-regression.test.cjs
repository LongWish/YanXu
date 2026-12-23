const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const test = require('node:test')
const { pathToFileURL } = require('node:url')
const { compileFunction } = require('node:vm')

function matches(value, condition) {
  if (condition?.or) return condition.or.some(option => matches(value, option))
  if (condition?.in) return condition.in.includes(value)
  if (condition && Object.hasOwn(condition, 'exists')) return (value !== undefined) === condition.exists
  if (condition && Object.hasOwn(condition, 'neq')) return value !== condition.neq
  if (condition && Object.hasOwn(condition, 'gt')) return typeof value === 'number' && value > condition.gt
  if (condition && Object.hasOwn(condition, 'lte')) return typeof value === 'number' && value <= condition.lte
  return Array.isArray(value) ? value.includes(condition) : value === condition
}

function query(tables, name, filter) {
  let start = 0
  let size = Infinity
  let fields
  const order = []
  const matchingRows = () => Object.values(tables[name]).filter(row =>
    Object.entries(filter).every(([key, condition]) => matches(key.split('.').reduce((value, part) => value?.[part], row), condition)))
  const chain = {
    orderBy: (field, direction) => { order.push([field, direction]); return chain },
    skip: count => { start = count; return chain },
    limit: count => { size = count; return chain },
    field: selection => { fields = Object.keys(selection); return chain },
    update: async patch => {
      const rows = matchingRows()
      for (const row of rows) Object.assign(row, patch)
      return { updated: rows.length }
    },
    get: async () => {
      const rows = matchingRows()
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

function aggregateQuery(tables, name) {
  let filter, group, limit
  const chain = {
    match: value => { filter = value; return chain },
    group: value => { group = value; return chain },
    limit: value => { limit = value; return chain },
    end: async () => {
      const { data } = await query(tables, name, filter).get()
      const groups = new Map()
      const [field, expected] = group.approved.sum.cond.if.eq
      for (const row of data) {
        const id = row[group._id.slice(1)]
        const item = groups.get(id) || { _id: id, total: 0, approved: 0 }
        item.total += group.total.sum
        item.approved += row[field.slice(1)] === expected ? group.approved.sum.cond.then : group.approved.sum.cond.else
        groups.set(id, item)
      }
      return { data: [...groups.values()].slice(0, limit) }
    }
  }
  return chain
}

let live
let conflictCount
let queryLog
const replaceField = Symbol('replace document field')

function source(tables, transactional) {
  return {
    collection(name) {
      return {
        aggregate: () => aggregateQuery(tables, name),
        doc: id => ({
          get: async () => ({ data: structuredClone(tables[name][id] ?? null) }),
          update: async fields => {
            const row = tables[name][id]
            const { recheck } = fields
            if (name !== 'tasks' || !recheck || typeof recheck !== 'object') return Object.assign(row, fields)
            if (replaceField in recheck) return Object.assign(row, fields, { recheck: recheck[replaceField] })
            if (row.recheck === null) {
              throw Object.assign(new Error("Cannot create field 'action' in element {recheck: null}"), { errCode: 100104 })
            }
            return Object.assign(row, fields, { recheck: { ...row.recheck, ...recheck } })
          },
          set: async fields => { tables[name][id] = { ...structuredClone(fields), _id: id } },
          remove: async () => { delete tables[name][id] }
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
    aggregate: { sum: sum => ({ sum }), cond: cond => ({ cond }), eq: eq => ({ eq }) },
    in: values => ({ in: values }), eq: value => value, exists: value => ({ exists: value }),
    neq: value => ({ neq: value }), gt: value => ({ gt: value }), lte: value => ({ lte: value }),
    or: (...options) => ({ or: options }),
    set: value => ({ [replaceField]: value })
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
const { BusinessError, hash, identifier } = require(projectPath + 'db')
const tasks = require(projectPath + 'tasks')
const entry = require.resolve(projectPath + 'index.obj.js')
const entryRequire = createRequire(entry)
const attachmentModule = require(projectPath + 'attachments')

function loadTasksWithStorage(storage) {
  const filename = require.resolve(projectPath + 'tasks')
  const localRequire = createRequire(filename)
  const module = { exports: {} }
  compileFunction(fs.readFileSync(filename, 'utf8'), ['require', 'module'], { filename })(name => {
    if (name !== './attachments') return localRequire(name)
    return { ...attachmentModule, createAttachmentMethods: access => attachmentModule.createAttachmentMethods(access, storage) }
  }, module)
  return module.exports
}

function loadCloudObject(taskMethods = tasks) {
  const module = { exports: {} }
  compileFunction(fs.readFileSync(entry, 'utf8'), ['require', 'module'], { filename: entry })(name => {
    if (name === './tasks') return taskMethods
    if (name === 'uni-id-common') return { createInstance: () => ({ checkToken: async uid => ({ uid }) }) }
    return entryRequire(name)
  }, module)
  return module.exports
}

const cloudObject = loadCloudObject()

function seed() {
  live = {
    projects: { p: { _id: 'p', name: '实验汇报', dueAt: 9000, revision: 0, createdBy: 'one' } },
    project_members: {}, tasks: {}, task_submissions: {}, task_attachment_uploads: {}, notifications: {},
    workflow_preferences: {}, deletion_jobs: {},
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

function invoke(uid, method, input, methods = cloudObject) {
  return methods[method].call({ getUniIdToken: () => uid, getClientInfo: () => ({}) }, input)
}

function task(id, status, prerequisiteIds = [], dueAt = 1000) {
  live.tasks[id] = {
    _id: id, projectId: 'p', title: id, assigneeUid: 'worker',
    dueAt, status, prerequisiteIds, version: 1, submissionCount: 0
  }
}

test('project completion follows current tasks and agrees for members, list pages and progress', async () => {
  seed()
  live.projects.empty = { ...live.projects.p, _id: 'empty', revision: 0 }
  for (const uid of ['one', 'worker']) {
    const _id = identifier('empty', uid)
    live.project_members[_id] = { _id, projectId: 'empty', uid, role: uid === 'one' ? 'owner' : 'member', joinedAt: 2 }
  }
  reviewedTask('reviewed')
  task('draft', 'draft')
  task('removed', 'changes_requested')
  live.tasks.removed.deletedAt = Date.now()
  const list = async (uid, limit = 50, offset = 0) => {
    const result = await invoke(uid, 'listMyProjects', { limit, offset })
    assert.equal(result.errCode, 0)
    return result.data
  }
  const completion = async expected => {
    for (const uid of ['one', 'worker']) {
      const { items } = await list(uid)
      assert.equal(items.find(item => item.projectId === 'p').completed, expected)
      const { data } = await invoke(uid, 'getProjectProgress', { projectId: 'p' })
      assert.equal(data.completed, expected)
    }
  }

  const { items, nextOffset } = await list('worker', 1)
  assert.deepEqual(items.map(item => [item.projectId, item.completed]), [['empty', false]])
  assert.equal(nextOffset, 1)
  assert.deepEqual((await list('worker', 1, nextOffset)).items.map(item => [item.projectId, item.completed]), [['p', false]])
  assert.deepEqual((await list('outsider')).items, [])
  await completion(false)

  const { data: preview } = await invoke('one', 'previewTaskRemoval', { taskId: 'draft' })
  assert.equal((await invoke('one', 'deleteTask', preview)).errCode, 0)
  await completion(true)

  const { data: draft } = await invoke('one', 'createTask', { projectId: 'p', requestId: 'new-draft', title: '追加草稿', draft: true })
  await completion(false)
  const { data: newPreview } = await invoke('one', 'previewTaskRemoval', { taskId: draft.taskId })
  assert.equal((await invoke('one', 'deleteTask', newPreview)).errCode, 0)
  await completion(true)

  const withdrawal = { taskId: 'reviewed', action: 'revoke_acceptance' }
  const reviewPreview = await tasks.previewReviewChange('one', withdrawal)
  assert.equal((await confirmChange('one', { ...withdrawal, reason: '重新检查报告' }, reviewPreview)).errCode, 0)
  await completion(false)
})

test('project reference writes are idempotent, visible to members and independent of acceptance', async () => {
  seed()
  task('target', 'approved')
  live.tasks.target.currentSubmissionId = 'approved-version'
  task('source', 'not_started')
  task('successor', 'not_started', ['target'])
  task('other', 'approved')
  const first = { fromTaskId: 'source', toTaskId: 'target', present: true }
  const writes = await Promise.all([
    invoke('one', 'setTaskReference', first),
    invoke('two', 'setTaskReference', { ...first, fromTaskId: 'other' })
  ])
  assert.deepEqual(writes.map(result => result.errCode), [0, 0])
  assert.ok(conflictCount > 0)
  assert.equal((await invoke('two', 'setTaskReference', first)).errCode, 0)
  const result = await invoke('worker', 'listProjectTasks', { projectId: 'p' })
  const target = result.data.items.find(item => item.taskId === 'target')
  assert.deepEqual(target.referenceFromIds.sort(), ['other', 'source'])
  assert.deepEqual(target.prerequisiteIds, [])
  assert.equal(target.status, 'approved')
  assert.equal(target.currentSubmissionId, 'approved-version')
  assert.equal(target.version, 1)
  assert.equal(result.data.items.find(item => item.taskId === 'successor').status, 'ready')
  assert.deepEqual(live.notifications, {})
  live.tasks.target.status = 'changes_requested'
  assert.equal((await invoke('two', 'setTaskReference', first)).errCode, 0)
  const removal = await invoke('two', 'setTaskReference', { ...first, present: false })
  assert.deepEqual(removal.data.referenceFromIds, ['other'])
  assert.equal(live.tasks.target.status, 'changes_requested')
})

test('project reference writes reject stale, private, cross-project and duplicate prerequisite endpoints', async () => {
  seed()
  task('source', 'not_started')
  task('target', 'pending_review')
  task('foreign', 'not_started')
  live.tasks.foreign.projectId = 'other-project'
  task('draft', 'draft')
  const input = { fromTaskId: 'source', toTaskId: 'target', present: true }
  const write = (changes = {}, uid = 'one') => invoke(uid, 'setTaskReference', { ...input, ...changes })
  assert.equal((await write()).errCode, 'REFERENCE_TARGET_CHANGED')
  live.tasks.target.status = 'approved'
  assert.equal((await write({}, 'worker')).errCode, 'FORBIDDEN')
  assert.equal((await write({ fromTaskId: 'foreign' })).errCode, 'INVALID_INPUT')
  assert.equal((await write({ fromTaskId: 'target' })).errCode, 'INVALID_INPUT')
  assert.equal((await write({ fromTaskId: 'draft' })).errCode, 'INVALID_INPUT')
  assert.equal((await write({ present: 'true' })).errCode, 'INVALID_INPUT')
  live.tasks.target.prerequisiteIds = ['source']
  assert.equal((await write()).errCode, 'REFERENCE_EXISTS_AS_DEPENDENCY')
  assert.equal(live.tasks.target.referenceFromIds, undefined)
})

test('marker and formal connections share the cycle guard across concurrent saves', async () => {
  seed()
  task('A', 'approved')
  task('B', 'not_started')
  const marker = { fromTaskId: 'B', toTaskId: 'A', present: true }
  const plan = { taskId: 'B', version: 1, changes: { prerequisiteIds: ['A'] } }
  const [a, b] = await Promise.all([
    invoke('one', 'setTaskReference', marker), invoke('two', 'updateTaskPlan', plan)
  ])
  assert.equal([a, b].filter(result => result.errCode === 0).length, 1)
  const rejected = [a, b].find(result => result.errCode === 'GRAPH_CYCLE')
  assert.ok(rejected)
  assert.deepEqual(rejected.data.cycle, a.errCode ? ['A', 'B', 'A'] : ['B', 'A', 'B'])
  assert.equal(live.projects.p.revision, 1)
})

test('cycles through markers are rejected during review preview and during task restoration', async () => {
  seed()
  for (const id of ['A', 'B', 'C']) task(id, 'approved')
  const mark = (fromTaskId, toTaskId, present = true) => invoke('one', 'setTaskReference', { fromTaskId, toTaskId, present })
  assert.equal((await mark('B','A')).errCode, 0)
  assert.equal((await mark('C','B')).errCode, 0)
  const cyclic = await mark('A','C')
  assert.equal(cyclic.errCode, 'GRAPH_CYCLE')
  assert.deepEqual(cyclic.data.cycle, ['C','B','A','C'])
  live.tasks.B.currentSubmissionId = 'approved-version'
  const review = { taskId:'B', action:'update_review_basis', reason:'更新要求', changes:{ prerequisiteIds:['A'] } }
  assert.equal((await invoke('one', 'previewReviewChange', review)).errCode, 'GRAPH_CYCLE')
  const preview = (await invoke('one', 'previewTaskRemoval', { taskId:'B' })).data
  const deleted = (await invoke('one', 'deleteTask', preview)).data
  assert.equal((await mark('A','C')).errCode, 0)
  assert.equal((await invoke('one','restoreTask', deleted)).errCode, 'GRAPH_CYCLE')
  assert.ok(live.tasks.B.deletedAt)
  assert.equal((await mark('A','C',false)).errCode, 0)
  assert.equal((await invoke('one','restoreTask', deleted)).errCode, 0)
  assert.deepEqual(live.tasks.B.referenceFromIds, ['C'])
})

test('reference markers survive recoverable deletion and are unlinked during permanent cleanup', async () => {
  seed()
  task('source', 'not_started')
  task('target', 'approved')
  assert.equal((await invoke('one', 'setTaskReference', { fromTaskId: 'source', toTaskId: 'target', present: true })).errCode, 0)
  const removeSource = async () => {
    const preview = (await invoke('one', 'previewTaskRemoval', { taskId: 'source' })).data
    assert.deepEqual(preview.successors, [])
    return (await invoke('one', 'deleteTask', preview)).data
  }
  const deleted = await removeSource()
  assert.deepEqual(live.tasks.target.referenceFromIds, ['source'])
  assert.equal((await invoke('one', 'restoreTask', deleted)).errCode, 0)
  assert.deepEqual(live.tasks.target.referenceFromIds, ['source'])
  const deletedAgain = await removeSource()
  live.tasks.source.deletedAt -= 31 * 86400000
  assert.equal((await invoke('one', 'purgeTask', deletedAgain)).errCode, 0)
  const { processDeletionJobs } = require(projectPath + 'deletion-jobs')
  await processDeletionJobs({})
  assert.equal(live.tasks.source, undefined)
  assert.deepEqual(live.tasks.target.referenceFromIds, [])
  assert.equal(live.tasks.target.status, 'approved')
})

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
  const rejected = await invoke('two', 'publishTask', { taskId, version: 1 })
  assert.equal(rejected.errCode, 'INVALID_INPUT')
  assert.equal(rejected.errMsg, '发布前请填写截止时间')
  assert.equal(live.tasks[taskId].status, 'draft')
  assert.equal(live.tasks[taskId].version, 1)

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
  const input = { taskId: 'A', action: 'revoke_acceptance' }
  assert.equal((await tasks.getTask('worker', { taskId: 'C' })).status, 'ready')
  const preview = await tasks.previewReviewChange('two', input)
  assert.equal(preview.recheckPolicy, 'preserve')
  assert.deepEqual(preview.impacts.map(row => [row.taskId, row.toStatus]), [['A', 'changes_requested'], ['B', 'approved']])
  assert.equal((await confirmChange('two', { ...input, reason: '上游重新测量' }, preview)).errCode, 0)
  assert.equal(live.tasks.B.status, 'approved')
  assert.equal((await tasks.getTask('worker', { taskId: 'C' })).status, 'ready')
  assert.equal(live.task_submissions['A-v1'].reviewStatus, 'approved')
  assert.equal(live.task_submissions['A-v1'].reviewHistory[0].action, 'revoke_acceptance')
})

test('a pending version sent to recheck can be withdrawn only with the current task version', async () => {
  seed()
  reviewedTask('A', 'pending_review')
  const input = { taskId: 'A', action: 'update_review_basis', changes: {
    acceptanceCriteria: '注明取样时间'
  } }
  const preview = await tasks.previewReviewChange('two', input)
  assert.equal((await confirmChange('two', input, preview)).errCode, 'INVALID_INPUT')
  assert.equal((await confirmChange('two', { ...input, reason: '   ' }, preview)).errCode, 'INVALID_INPUT')
  assert.equal(live.tasks.A.status, 'pending_review')
  assert.equal(live.projects.p.revision, preview.revision)
  assert.equal(live.task_submissions['A-v1'].reviewHistory, undefined)
  assert.equal((await confirmChange('two', { ...input, reason: '  调整要求  ' }, preview)).errCode, 0)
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
  live.tasks.B.recheck = null
  reviewedTask('C', 'pending_review', ['B'])
  task('D', 'not_started', ['B'])
  task('E', 'in_progress', ['A'])
  reviewedTask('F', 'recheck', ['A'])
  live.tasks.F.recheck = { action: 'update_review_basis', legacyDetail: '旧复核信息' }
  const input = { taskId: 'A', action: 'revoke_acceptance', reason: '修订测量' }
  const preview = await tasks.previewReviewChange('two', input)
  assert.ok(preview.impacts.some(row => row.taskId === 'D' && row.toStatus === 'waiting'))
  assert.equal((await confirmChange('two', input, preview)).errCode, 0)
  assert.equal(live.tasks.B.status, 'recheck')
  assert.equal(live.tasks.C.status, 'recheck')
  for (const id of ['B', 'C', 'F']) {
    const event = live.task_submissions[id + '-v1'].reviewHistory.at(-1)
    assert.deepEqual(live.tasks[id].recheck, event)
    assert.equal(event.reason, input.reason)
  }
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
  assert.equal(live.tasks.B.recheck, null)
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
  assert.equal((await confirmChange('one', {
    ...input, changes: { ...input.changes, acceptanceCriteria: '另一项变更' }
  }, preview)).errCode, 'RECHECK_PREVIEW_STALE')
  assert.equal((await tasks.previewReviewChange('one', { ...input, reason: '事先填写的原因' })).confirmation, preview.confirmation)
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

test('scheduled display changes do not invalidate an otherwise unchanged review confirmation', async context => {
  seed()
  let now = 100
  context.mock.method(Date, 'now', () => now)
  reviewedTask('A')
  task('B', 'not_started', ['A'])
  live.tasks.B.plannedStartAt = 200
  const input = { taskId: 'A', action: 'revoke_acceptance', reason: '复测' }
  const preview = await tasks.previewReviewChange('one', input)
  assert.equal(preview.impacts.find(item => item.taskId === 'B').fromStatus, 'scheduled')
  now = 201
  const result = await confirmChange('one', input, preview)
  assert.equal(result.errCode, 0)
  assert.equal(result.data.impacts.find(item => item.taskId === 'B').fromStatus, 'ready')
  assert.equal(live.tasks.A.status, 'changes_requested')
  assert.equal(live.tasks.B.status, 'not_started')
})

test('re-previewing an incremental link preserves prerequisites saved concurrently', async () => {
  seed()
  reviewedTask('A')
  reviewedTask('B')
  reviewedTask('C', 'recheck')
  const edit = fromTaskId => ({
    taskId: 'C', action: 'update_review_basis', prerequisiteChange: { fromTaskId, present: true }, reason: '补前置'
  })
  const first = await tasks.previewReviewChange('one', edit('A'))
  const other = await tasks.previewReviewChange('two', edit('B'))
  assert.equal((await confirmChange('two', edit('B'), other)).errCode, 0)
  assert.equal((await confirmChange('one', edit('A'), first)).errCode, 'RECHECK_PREVIEW_STALE')
  const refreshed = await tasks.previewReviewChange('one', edit('A'))
  assert.deepEqual(refreshed.details, [{ field: 'prerequisiteIds', from: ['B'], to: ['A', 'B'] }])
  assert.equal((await confirmChange('one', edit('A'), refreshed)).errCode, 0)
  assert.deepEqual(live.tasks.C.prerequisiteIds, ['A', 'B'])
  assert.equal((await invoke('one', 'previewReviewChange', edit('A'))).errCode, 'NO_CHANGES')
  const remove = { ...edit('A'), prerequisiteChange: { fromTaskId: 'A', present: false } }
  const removal = await tasks.previewReviewChange('one', remove)
  assert.equal((await confirmChange('one', remove, removal)).errCode, 0)
  assert.deepEqual(live.tasks.C.prerequisiteIds, ['B'])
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
  const response = await cloudObject.listMyNotifications.call({
    getUniIdToken: () => 'worker', getClientInfo: () => ({})
  })
  assert.equal(response.errCode, 0)
  assert.deepEqual(response.data.items.map(row => [row.notificationId, row.projectName, row.taskTitle]),
    [['n1', '实验汇报', '作图'], ['n2', '实验汇报', null]])
})

test('clears only the caller’s read notifications in the selected project', async () => {
  seed()
  live.projects.q = { _id: 'q', name: '另一项目' }
  live.project_members[identifier('q', 'worker')] = { projectId: 'q', uid: 'worker', role: 'member' }
  for (const [id, projectId, recipientUid, readAt] of [
    ['p-read', 'p', 'worker', 1], ['p-unread', 'p', 'worker', null],
    ['p-owner', 'p', 'one', 1], ['q-read', 'q', 'worker', 1]
  ]) {
    live.notifications[id] = { _id: id, projectId, recipientUid, taskId: 'T', readAt, createdAt: 1 }
  }
  assert.deepEqual((await invoke('worker', 'clearReadNotifications', { projectId: 'p' })).data, { clearedCount: 1 })
  assert.deepEqual((await invoke('worker', 'clearReadNotifications', { projectId: 'p' })).data, { clearedCount: 0 })
  assert.ok(live.notifications['p-read'].clearedAt)
  assert.equal((await invoke('worker', 'markRead', { notificationId: 'p-read' })).errCode, 'NOT_FOUND')
  assert.deepEqual((await invoke('worker', 'listMyNotifications', { projectId: 'p' })).data.items.map(row => row.notificationId), ['p-unread'])
  assert.deepEqual((await invoke('worker', 'listMyNotifications', {})).data.items.map(row => row.notificationId), ['p-unread', 'q-read'])
  assert.equal((await invoke('one', 'listMyNotifications', { projectId: 'p' })).data.items[0].notificationId, 'p-owner')
  assert.equal((await invoke('one', 'clearReadNotifications', { projectId: 'q' })).errCode, 'FORBIDDEN')
  assert.ok((await invoke('worker', 'markRead', { notificationId: 'p-unread' })).data.readAt > 0)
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
  const source = fs.readFileSync(require.resolve('../services/project.js'), 'utf8')
    .replace("'./example-projects.mjs'", JSON.stringify(pathToFileURL(require.resolve('../services/example-projects.mjs')).href))
  const { listAll } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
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
  const permitted = (await invoke('one', 'listMemberHistory', { projectId })).data.items[0]
  assert.equal(permitted.rejoinAllowed, true)
  assert.equal(permitted.status, 'removed')
  assert.equal((await invoke('worker', 'allowMemberRejoin', { ...target, allowed: false })).errCode, 'FORBIDDEN')
  assert.equal((await invoke('one', 'allowMemberRejoin', { ...target, allowed: 'false' })).errCode, 'INVALID_INPUT')
  const revoked = await invoke('one', 'allowMemberRejoin', { ...target, allowed: false })
  assert.equal(revoked.data.rejoinAllowed, false)
  assert.equal((await invoke('two', 'joinProject', { code })).errCode, 'REJOIN_BLOCKED')
  assert.equal((await invoke('one', 'allowMemberRejoin', { ...target, allowed: true })).data.rejoinAllowed, true)
  assert.equal((await invoke('two', 'getProject', { projectId })).errCode, 'FORBIDDEN')
  assert.equal((await invoke('two', 'joinProject', { code })).data.role, 'member')
  assert.equal((await invoke('one', 'allowMemberRejoin', { ...target, allowed: false })).errCode, 'MEMBER_NOT_REMOVED')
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

function attachmentFixture() {
  const objects = new Map()
  const inputFiles = new Map()
  const storage = {
    allocate: key => 'private/' + key,
    write: async (key, bytes) => {
      const row = Object.values(live.task_attachment_uploads).find(row => row.objectKey === key)
      assert.equal(row?.sha256, hash(bytes))
      objects.set(key, Buffer.from(bytes))
    },
    read: async key => objects.get(key),
    reclaim: async key => { objects.delete(key) }
  }
  const methods = loadCloudObject(loadTasksWithStorage(storage))
  const call = (uid, method, input) => invoke(uid, method, { taskId: 'A', ...input }, methods)
  async function stage(requestId, content = 'first') {
    const file = { requestId, fileName: 'data.xlsx', bytes: Buffer.byteLength(content), contentType: 'application/octet-stream' }
    const begun = await call('worker', 'beginAttachmentUpload', file)
    assert.equal(begun.errCode, 0)
    const { uploadId } = begun.data
    inputFiles.set(uploadId, content)
    return { uploadId, file, upload: begun.data }
  }
  const complete = (uploadId, content = inputFiles.get(uploadId)) => call('worker', 'uploadAttachment', {
    uploadId, contentBase64: Buffer.from(content).toString('base64')
  })
  const submit = (requestId, ...uploadIds) => call('worker', 'submitTask', { requestId, summary: '实验结果', uploadIds })
  return { objects, storage, call, stage, complete, submit }
}

test('attachment storage requires Alipay cloud context while existing link submissions remain available', async () => {
  seed()
  task('A', 'in_progress')
  assert.equal((await invoke('worker', 'beginAttachmentUpload', {
    taskId: 'A', requestId: 'file', fileName: 'test.txt', contentType: 'text/plain', bytes: 5
  })).errCode, 'ATTACHMENT_STORAGE_UNAVAILABLE')
  assert.deepEqual(live.task_attachment_uploads, {})
  const result = await invoke('worker', 'submitTask', {
    taskId: 'A', requestId: 'link', summary: '现有交付', url: 'https://example.com/result'
  })
  assert.equal(result.errCode, 0)
  assert.deepEqual(result.data.attachments, [])
})

test('same-name files stay bound to separate reviewed versions and downloads require current membership', async () => {
  seed()
  task('A', 'in_progress')
  const { call, stage, complete, submit, storage, objects } = attachmentFixture()
  const first = await stage('upload-a')
  assert.equal((await call('two', 'uploadAttachment', { uploadId: first.uploadId, contentBase64: 'Zmlyc3Q=' })).errCode, 'FORBIDDEN')
  assert.equal((await submit('first', first.uploadId)).errCode, 'ATTACHMENT_NOT_CONFIRMED')
  assert.equal((await complete(first.uploadId)).errCode, 0)
  const original = (await submit('first', first.uploadId)).data
  assert.deepEqual((await submit('first', first.uploadId)).data, original)
  assert.equal((await call('worker', 'submitTask', {
    requestId: 'first', summary: '改了说明', uploadIds: [first.uploadId]
  })).errCode, 'REQUEST_CONFLICT')
  assert.equal(original.attachments[0].fileName, 'data.xlsx')
  assert.equal(original.attachments[0].objectKey, undefined)
  assert.equal((await call('one', 'reviewSubmission', {
    submissionId: original.submissionId, decision: 'return', comment: '请补充'
  })).errCode, 0)
  const second = await stage('upload-b', 'second')
  assert.equal((await complete(second.uploadId)).errCode, 0)
  const revised = (await submit('second', second.uploadId)).data
  assert.equal(revised.versionNo, 2)
  const firstLink = { submissionId: original.submissionId, attachmentId: first.uploadId }
  const secondLink = { submissionId: revised.submissionId, attachmentId: second.uploadId }
  assert.equal(Buffer.from((await call('one', 'downloadAttachment', firstLink)).data.contentBase64, 'base64').toString(), 'first')
  assert.equal(Buffer.from((await call('one', 'downloadAttachment', secondLink)).data.contentBase64, 'base64').toString(), 'second')
  assert.equal((await call('one', 'downloadAttachment', { ...firstLink, attachmentId: second.uploadId })).errCode,
    'ATTACHMENT_NOT_FOUND')
  live.project_members[identifier('p', 'two')].status = 'left'
  assert.equal((await call('two', 'downloadAttachment', firstLink)).errCode, 'FORBIDDEN')
  const row = live.task_attachment_uploads[first.uploadId]
  assert.equal(await attachmentModule.cleanupUpload(first.uploadId, storage, row.expiresAt), false)
  assert.equal(objects.has(row.objectKey), true)
  assert.equal(live.task_attachment_uploads[first.uploadId].state, 'consumed')
  objects.set(row.objectKey, Buffer.from('alter'))
  assert.equal((await call('one', 'downloadAttachment', firstLink)).errCode, 'ATTACHMENT_UNAVAILABLE')
})

test('retry confirms the same official object after an interrupted storage operation', async () => {
  seed()
  task('A', 'in_progress')
  const { call, stage, complete, storage, objects } = attachmentFixture()
  const { uploadId, file, upload } = await stage('retry')
  const retried = await call('worker', 'beginAttachmentUpload', file)
  assert.deepEqual(retried.data, upload)
  const write = storage.write
  storage.write = async (key, bytes) => {
    await write(key, bytes)
    throw new BusinessError('STORAGE_INTERRUPTED', '模拟对象写完后中断')
  }
  assert.equal((await complete(uploadId)).errCode, 'STORAGE_INTERRUPTED')
  const before = live.task_attachment_uploads[uploadId]
  assert.equal(before.state, 'pending')
  assert.ok(objects.has(before.objectKey))
  storage.write = write
  assert.equal((await complete(uploadId, 'other')).errCode, 'REQUEST_CONFLICT')
  assert.equal((await complete(uploadId)).errCode, 0)
  assert.equal(live.task_attachment_uploads[uploadId].sha256, hash('first'))
  assert.equal(objects.size, 1)
})

test('cleanup claim blocks a competing submission and retries after in-flight writes finish', async () => {
  seed()
  task('A', 'in_progress')
  const { stage, complete, submit, storage, objects } = attachmentFixture()
  const { uploadId } = await stage('late')
  assert.equal((await complete(uploadId)).errCode, 0)
  const row = live.task_attachment_uploads[uploadId]
  assert.equal(await attachmentModule.cleanupUpload(uploadId, storage, row.uploadUntil - 1), false)
  const reclaim = storage.reclaim
  storage.reclaim = async () => {
    assert.equal((await submit('late', uploadId)).errCode, 'ATTACHMENT_UNAVAILABLE')
    throw new Error('in-flight upload')
  }
  await assert.rejects(attachmentModule.cleanupUpload(uploadId, storage, row.expiresAt), /in-flight upload/)
  assert.equal(live.task_attachment_uploads[uploadId].state, 'cleaning')
  assert.equal(objects.has(row.objectKey), true)
  storage.reclaim = reclaim
  assert.equal(await attachmentModule.cleanupUpload(uploadId, storage, row.expiresAt), true)
  assert.equal(live.task_attachment_uploads[uploadId].state, 'cleaned')
  assert.equal(objects.size, 0)
  assert.deepEqual(live.task_submissions, {})
})

test('owner can block sensitive downloads and queue deletion while preserving review and manifest', async () => {
  seed()
  task('A', 'in_progress')
  const { call, stage, complete, submit, storage, objects } = attachmentFixture()
  const { uploadId } = await stage('sensitive')
  await complete(uploadId)
  const { submissionId } = (await submit('submitted', uploadId)).data
  const input = { submissionId, attachmentId: uploadId, reason: '误传资料' }
  const row = live.task_attachment_uploads[uploadId]
  assert.equal(await attachmentModule.cleanupUpload(uploadId, storage, row.uploadUntil), false)
  assert.equal((await call('two', 'removeSubmissionAttachment', input)).errCode, 'FORBIDDEN')
  assert.equal((await call('one', 'reviewSubmission', { submissionId, decision: 'approve' })).errCode, 0)
  const before = structuredClone(live.task_submissions[submissionId].attachments)
  const removed = (await call('one', 'removeSubmissionAttachment', input)).data
  assert.deepEqual((await call('one', 'removeSubmissionAttachment', input)).data, removed)
  assert.equal(live.task_attachment_uploads[uploadId].encryptionKey, null)
  assert.equal((await call('worker', 'downloadAttachment', input)).errCode, 'ATTACHMENT_REMOVED')
  const history = (await call('worker', 'listSubmissions')).data.items[0]
  assert.deepEqual(history.attachments, [removed])
  assert.equal(history.attachmentRemovals, undefined)
  assert.equal(history.reviewStatus, 'approved')
  assert.deepEqual(live.task_submissions[submissionId].attachments, before)
  assert.equal(await attachmentModule.cleanupUpload(uploadId, storage, row.uploadUntil), false)
  const due = live.task_attachment_uploads[uploadId].cleanupAt
  assert.deepEqual(await attachmentModule.cleanupAttachments(storage, due), { checked: 1, cleaned: 1, failed: 0 })
  assert.equal(objects.size, 0)
})

test('an invalid second attachment rolls back the first attachment and the submission', async () => {
  seed()
  task('A', 'in_progress')
  const { stage, complete, submit } = attachmentFixture()
  const resultA = await stage('one')
  const resultB = await stage('two')
  const [first, second] = [resultA.uploadId, resultB.uploadId].sort()
  await complete(first)
  assert.equal((await submit('both', first, second)).errCode, 'ATTACHMENT_NOT_CONFIRMED')
  assert.equal(live.task_attachment_uploads[first].state, 'confirmed')
  assert.equal(live.tasks.A.status, 'in_progress')
  assert.deepEqual(live.task_submissions, {})
  await complete(second)
  assert.equal((await submit('both', second, first)).errCode, 0)
  assert.equal((await submit('both', first, second)).errCode, 0)
  assert.equal(Object.keys(live.task_submissions).length, 1)
})

test('configured attachment limits apply to new writes while earlier registrations and submission retries survive', async t => {
  seed()
  task('A', 'in_progress')
  const { call, stage, complete, submit } = attachmentFixture()
  const limits = require(projectPath + 'attachments.config.json')
  const defaults = { ...limits }
  t.after(() => Object.assign(limits, defaults))
  const first = await stage('first')
  const second = await stage('second')
  limits.maxFileBytes = 4
  const denied = await call('worker', 'beginAttachmentUpload', { ...first.file, requestId: 'new' })
  assert.equal(denied.errCode, 'ATTACHMENT_LIMIT_EXCEEDED')
  assert.equal(denied.data.maxFileBytes, 4)
  assert.deepEqual((await call('worker', 'beginAttachmentUpload', first.file)).data, first.upload)
  assert.equal((await complete(first.uploadId)).errCode, 0)
  assert.equal((await complete(second.uploadId)).errCode, 0)

  limits.maxFilesPerSubmission = 1
  const blocked = await submit('both', first.uploadId, second.uploadId)
  assert.equal(blocked.errCode, 'ATTACHMENT_LIMIT_EXCEEDED')
  assert.equal(blocked.data.maxFilesPerSubmission, 1)
  assert.equal(live.task_attachment_uploads[first.uploadId].state, 'confirmed')
  limits.maxFilesPerSubmission = 2
  limits.maxTotalBytesPerSubmission = 9
  const tooLarge = await submit('both', first.uploadId, second.uploadId)
  assert.equal(tooLarge.errCode, 'ATTACHMENT_LIMIT_EXCEEDED')
  assert.equal(tooLarge.data.maxTotalBytesPerSubmission, 9)
  assert.equal(live.task_attachment_uploads[first.uploadId].state, 'confirmed')
  limits.maxTotalBytesPerSubmission = 10
  const accepted = await submit('both', first.uploadId, second.uploadId)
  assert.equal(accepted.errCode, 0)
  limits.maxFilesPerSubmission = 1
  assert.deepEqual((await submit('both', first.uploadId, second.uploadId)).data, accepted.data)
})

test('a 4 MiB upload fits the ordinary cloud-object envelope and larger files are rejected at registration', async () => {
  seed()
  task('A', 'in_progress')
  const { call, stage, complete } = attachmentFixture()
  const bytes = 4 * 1024 * 1024
  const fileContent = 'x'.repeat(bytes)
  const refused = await call('worker', 'beginAttachmentUpload', {
    requestId: 'oversize', fileName: 'large.bin', bytes: bytes + 1, contentType: 'application/octet-stream'
  })
  assert.equal(refused.errCode, 'ATTACHMENT_LIMIT_EXCEEDED')
  assert.equal(refused.data.maxFileBytes, bytes)
  assert.deepEqual(live.task_attachment_uploads, {})
  const { uploadId } = await stage('at-limit', fileContent)
  const base64 = Buffer.from(fileContent).toString('base64')
  assert.ok(Buffer.byteLength(JSON.stringify({ taskId: 'A', uploadId, contentBase64: base64 })) < 6000000)
  assert.equal((await complete(uploadId)).errCode, 0)
})

test('DCloud stores authenticated ciphertext rather than attachment contents', async t => {
  const { nativeAttachmentStorage } = require(projectPath + 'attachment-storage')
  const cloud = global.uniCloud
  t.after(() => { global.uniCloud = cloud })
  const objects = new Map()
  global.uniCloud = {
    getCloudInfos: () => [{ provider: 'alipay', spaceId: 'env-test' }],
    async uploadFile({ cloudPath, fileContent }) {
      const fileID = 'cloud://env-test/' + cloudPath
      objects.set(fileID, fileContent)
      return { fileID }
    },
    async downloadFile({ fileID }) { return { fileContent: objects.get(fileID) } }
  }
  const storage = nativeAttachmentStorage()
  const id = storage.allocate('a'.repeat(32))
  const otherId = storage.allocate('b'.repeat(32))
  const key = '01'.repeat(32)
  const payload = Buffer.from('test attachment plaintext')
  await storage.write(id, payload, key)
  const encrypted = objects.get(id)
  assert.equal(encrypted.includes(payload), false)
  assert.deepEqual(await storage.read(id, key), payload)
  await assert.rejects(storage.read(id, '02'.repeat(32)), { code: 'ATTACHMENT_UNAVAILABLE' })
  objects.set(otherId, encrypted)
  await assert.rejects(storage.read(otherId, key), { code: 'ATTACHMENT_UNAVAILABLE' })
  encrypted[encrypted.length - 1] ^= 1
  await assert.rejects(storage.read(id, key), { code: 'ATTACHMENT_UNAVAILABLE' })
})

test('deleting a task disconnects editable successors and restores only explicitly requested lines', async () => {
  seed()
  task('A', 'not_started')
  task('B', 'not_started', ['A'])
  task('C', 'draft', ['A'])
  const { data: preview } = await invoke('two', 'previewTaskRemoval', { taskId: 'A' })
  assert.equal(preview.canConfirm, true)
  assert.deepEqual(preview.successors.map(row => row.taskId), ['B', 'C'])
  assert.equal((await invoke('worker', 'deleteTask', preview)).errCode, 'FORBIDDEN')
  const { data: deleted } = await invoke('two', 'deleteTask', preview)
  assert.deepEqual(deleted.detachedSuccessorIds, ['B', 'C'])
  assert.deepEqual(live.tasks.B.prerequisiteIds, [])
  assert.deepEqual(live.tasks.C.prerequisiteIds, [])
  assert.equal((await invoke('worker', 'getTask', { taskId: 'A' })).errCode, 'NOT_FOUND')
  assert.deepEqual((await invoke('worker', 'listMyTasks', {})).data.items.map(row => row.taskId), ['B'])
  assert.deepEqual((await invoke('worker', 'getProjectProgress', { projectId: 'p' })).data.total, 1)
  assert.equal((await invoke('worker', 'listDeletedTasks', { projectId: 'p' })).errCode, 'FORBIDDEN')
  const { data: recycleBin } = await invoke('one', 'listDeletedTasks', { projectId: 'p' })
  assert.equal(recycleBin.items[0].restoreUntil, deleted.deletedAt + 30 * 86400000)
  assert.deepEqual(Object.values(live.notifications).map(row => row.type), ['dependencies_changed', 'task_unlocked'])
  const { data: restored } = await invoke('one', 'restoreTask', {
    taskId: 'A', version: deleted.version, reconnectSuccessorIds: ['B']
  })
  assert.deepEqual(restored.detachedSuccessorIds, ['C'])
  assert.deepEqual(live.tasks.B.prerequisiteIds, ['A'])
  assert.deepEqual(live.tasks.C.prerequisiteIds, [])
  assert.equal((await invoke('worker', 'getTask', { taskId: 'B' })).data.status, 'waiting')
})

test('removal confirmations bind the action and reject stale plans or locked successors before writing', async () => {
  seed()
  task('A', 'not_started')
  task('B', 'pending_review', ['A'])
  task('C', 'not_started', ['A'])
  const { data: preview } = await invoke('one', 'previewTaskRemoval', { taskId: 'A' })
  assert.equal(preview.canConfirm, false)
  assert.deepEqual(preview.blockingTasks.map(row => row.taskId), ['B'])
  const before = structuredClone(live)
  assert.equal((await invoke('one', 'deleteTask', preview)).errCode, 'TASK_SUCCESSORS_LOCKED')
  assert.equal((await invoke('one', 'withdrawTaskPublication', preview)).errCode, 'TASK_REMOVAL_STALE')
  assert.deepEqual(live, before)
  assert.equal((await invoke('one', 'setRecheckPolicy', { projectId: 'p', recheckPolicy: 'automatic' })).errCode, 0)
  assert.equal((await invoke('one', 'deleteTask', preview)).errCode, 'TASK_REMOVAL_STALE')
})

test('withdrawing an unstarted publication returns it to draft and keeps draft dependencies', async () => {
  seed()
  task('A', 'not_started')
  task('B', 'not_started', ['A'])
  task('C', 'draft', ['A'])
  const { data: preview } = await invoke('one', 'previewTaskRemoval', { taskId: 'A', action: 'withdraw_publication' })
  const result = await invoke('one', 'withdrawTaskPublication', preview)
  assert.equal(result.errCode, 0)
  assert.equal(result.data.status, 'draft')
  assert.deepEqual(result.data.detachedSuccessorIds, ['B'])
  assert.deepEqual(live.tasks.B.prerequisiteIds, [])
  assert.deepEqual(live.tasks.C.prerequisiteIds, ['A'])
  assert.equal((await invoke('one', 'listDeletedTasks', { projectId: 'p' })).data.items.length, 0)
})

test('project deletion hides tasks, versions and notifications, invalidates invites, and restores existing attachments', async () => {
  seed()
  task('A', 'in_progress')
  const { stage, complete, submit, call, objects } = attachmentFixture()
  const { uploadId } = await stage('document')
  await complete(uploadId)
  const { submissionId } = (await submit('one', uploadId)).data
  const attachment = { attachmentId: uploadId, submissionId }
  live.notifications.n = { _id: 'n', projectId: 'p', taskId: 'A', recipientUid: 'worker', createdAt: 1, readAt: 1 }
  const { data: { revision } } = await invoke('one', 'getProject', { projectId: 'p' })
  assert.equal((await invoke('two', 'deleteProject', { projectId: 'p', revision })).errCode, 'FORBIDDEN')
  const { data: deleted } = await invoke('one', 'deleteProject', { projectId: 'p', revision })
  assert.equal((await invoke('worker', 'getTask', { taskId: 'A' })).errCode, 'PROJECT_DELETED')
  assert.equal((await invoke('worker', 'listMyProjects', {})).data.items.length, 0)
  assert.equal((await invoke('worker', 'listMyTasks', { view: 'pending_review' })).data.items.length, 0)
  assert.equal((await invoke('worker', 'listMyNotifications', {})).data.items.length, 0)
  assert.equal((await invoke('worker', 'markRead', { notificationId: 'n' })).errCode, 'PROJECT_DELETED')
  assert.equal((await call('worker', 'downloadAttachment', attachment)).errCode, 'PROJECT_DELETED')
  assert.equal((await call('one', 'reviewSubmission', { submissionId, decision: 'approve' })).errCode, 'PROJECT_DELETED')
  assert.equal((await invoke('new', 'joinProject', { code: 'INVITE' })).errCode, 'INVITE_INVALID')
  assert.equal(objects.size, 1)
  assert.equal((await invoke('worker', 'listDeletedProjects', {})).data.items.length, 0)
  assert.equal((await invoke('one', 'listDeletedProjects', {})).data.items.length, 1)
  assert.equal((await invoke('one', 'restoreProject', { projectId: 'p', revision })).errCode, 'VERSION_CONFLICT')
  assert.equal((await invoke('one', 'restoreProject', { projectId: 'p', revision: deleted.revision })).errCode, 0)
  assert.equal((await invoke('new', 'joinProject', { code: 'INVITE' })).errCode, 'INVITE_INVALID')
  assert.equal((await invoke('worker', 'listMyNotifications', {})).data.items.length, 1)
  assert.equal((await call('worker', 'downloadAttachment', attachment)).errCode, 0)
})

test('expired trash cannot be restored and an invalid reconnect makes no partial write', async () => {
  seed()
  task('A', 'not_started')
  task('B', 'not_started', ['A'])
  const { data: preview } = await invoke('one', 'previewTaskRemoval', { taskId: 'A' })
  const { data: deleted } = await invoke('one', 'deleteTask', preview)
  live.tasks.B.status = 'in_progress'
  const failed = await invoke('one', 'restoreTask', {
    taskId: 'A', version: deleted.version, reconnectSuccessorIds: ['B']
  })
  assert.equal(failed.errCode, 'TASK_RESTORE_SUCCESSOR')
  assert.equal(live.tasks.A.deletedAt, deleted.deletedAt)
  assert.deepEqual(live.tasks.B.prerequisiteIds, [])
  live.tasks.A.deletedAt = Date.now() - 31 * 86400000
  assert.equal((await invoke('one', 'restoreTask', { taskId: 'A', version: deleted.version })).errCode, 'RESTORE_EXPIRED')
  live.projects.p.deletedAt = Date.now() - 31 * 86400000
  assert.equal((await invoke('one', 'restoreProject', { projectId: 'p', revision: live.projects.p.revision })).errCode,
    'RESTORE_EXPIRED')
})

test('delivery material policy keeps old tasks strict and allows optional summary-only submissions', async () => {
  seed()
  task('A', 'in_progress')
  const input = { taskId: 'A', requestId: 'result', summary: '实验小结' }
  assert.equal((await invoke('worker', 'getTask', { taskId: 'A' })).data.requireDeliveryMaterials, true)
  assert.equal((await invoke('worker', 'submitTask', input)).errCode, 'DELIVERY_MATERIALS_REQUIRED')
  assert.equal((await invoke('worker', 'updateTaskPlan', {
    taskId: 'A', version: 1, changes: { requireDeliveryMaterials: false }
  })).errCode, 'FORBIDDEN')
  assert.equal((await invoke('one', 'updateTaskPlan', {
    taskId: 'A', version: 1, changes: { requireDeliveryMaterials: false }
  })).errCode, 0)
  const submission = await invoke('worker', 'submitTask', input)
  assert.equal(submission.data.url, '')
  assert.equal(submission.data.reviewStatus, 'pending')
})

test('user workflow defaults affect only new projects and personal projects start owner tasks automatically', async () => {
  seed()
  assert.equal((await invoke('one', 'setWorkflowPreferences', { workflow: { preset: 'personal' } })).errCode, 0)
  assert.equal((await invoke('one', 'getProject', { projectId: 'p' })).data.workflow.preset, 'strict')
  const { data: project } = await invoke('one', 'createProject', { requestId: 'personal', name: '计划', goal: '备考' })
  assert.equal(project.workflow.preset, 'personal')
  assert.equal((await invoke('one', 'rotateInvite', project)).errCode, 'PERSONAL_PROJECT')
  const created = await invoke('one', 'createTask', { projectId: project.projectId, requestId: 'review', title: '复习',
    deliverable: '复习笔记', acceptanceCriteria: '完成', dueAt: Date.now() + 3600000, requireDeliveryMaterials: false })
  assert.equal(created.data.status, 'in_progress')
  assert.equal(created.data.assigneeUid, 'one')
  const outcome = await invoke('one', 'submitTask', { taskId: created.data.taskId, requestId: 'done', summary: '完成' })
  assert.equal(outcome.data.completionMode, 'executor')
  assert.equal(outcome.data.reviewStatus, 'approved')
  assert.equal(outcome.data.confirmedBy, 'one')
  assert.deepEqual(live.notifications, {})
})

test('project presets seed new tasks and changing defaults keeps legacy tasks and pending versions intact', async () => {
  seed()
  task('A', 'in_progress')
  task('B', 'not_started', ['A'])
  const { data: original } = await invoke('worker', 'submitTask', {
    taskId: 'A', requestId: 'manual', summary: '完成', url: 'https://example.org'
  })
  const proposal = { projectId: 'p', workflow: { preset: 'automatic' } }
  const { data: preview } = await invoke('one', 'previewProjectWorkflow', proposal)
  assert.deepEqual(preview.eligibleTasks, [])
  assert.equal((await invoke('one', 'setProjectWorkflow', { ...proposal, ...preview })).errCode, 0)
  assert.equal((await invoke('one', 'setProjectWorkflow', { ...proposal, ...preview })).errCode, 'WORKFLOW_PREVIEW_STALE')
  assert.equal(live.tasks.A.status, 'pending_review')
  const created = await invoke('one', 'createTask', {
    projectId: 'p', requestId: 'new-defaults', title: '结果图', deliverable: '图', acceptanceCriteria: '有单位',
    assigneeUid: 'worker', dueAt: 8000, prerequisiteIds: ['A'], requireDeliveryMaterials: false
  })
  assert.equal(created.errCode, 0)
  assert.equal(created.data.status, 'waiting')
  assert.equal(created.data.startMode, 'automatic')
  assert.equal(created.data.reviewMode, 'executor')
  const strict = { ...proposal, workflow: { preset: 'strict' } }
  const strictPreview = (await invoke('one', 'previewProjectWorkflow', strict)).data
  assert.equal((await invoke('one', 'setProjectWorkflow', { ...strict, ...strictPreview })).errCode, 0)
  assert.deepEqual(live.projects.p.legacyTaskWorkflow, { startMode: 'manual', reviewMode: 'manual' })
  const { taskId } = created.data
  assert.equal((await invoke('worker', 'getTask', { taskId: 'B' })).data.startMode, 'manual')
  assert.equal((await invoke('one', 'reviewSubmission', { taskId: 'A', submissionId: original.submissionId, decision: 'approve' })).errCode, 0)
  assert.equal((await invoke('worker', 'getTask', { taskId: 'B' })).data.status, 'ready')
  assert.equal(live.tasks[taskId].status, 'in_progress')
  const result = await invoke('worker', 'submitTask', { taskId, requestId: 'done', summary: '完成' })
  assert.equal(result.data.reviewStatus, 'approved')
  assert.equal(result.data.completionMode, 'executor')
})

test('a task overrides project defaults independently and mode edits affect only future submissions', async () => {
  seed()
  const now = Date.now()
  live.projects.p.dueAt = now + 3600000
  const created = await invoke('one', 'createTask', {
    projectId: 'p', requestId: 'custom-modes', title: '自动开工的人工审核任务', deliverable: '图', acceptanceCriteria: '有单位',
    assigneeUid: 'worker', dueAt: live.projects.p.dueAt, plannedStartAt: now + 60000, startMode: 'automatic', reviewMode: 'manual'
  })
  assert.equal(created.errCode, 0)
  const { taskId } = created.data
  assert.equal(created.data.status, 'scheduled')
  assert.equal((await invoke('worker', 'startTask', { taskId })).errCode, 'AUTO_START_ENABLED')
  assert.equal((await tasks.runTaskAutomation(now)).started, 0)
  assert.equal((await tasks.runTaskAutomation(now + 60000)).started, 1)
  assert.equal((await tasks.runTaskAutomation(now + 60001)).started, 0)
  assert.equal(Object.values(live.notifications).filter(row => row.type === 'task_auto_started').length, 1)
  const submit = requestId => invoke('worker', 'submitTask', { taskId, requestId, summary: '完成', url: 'https://example.org' })
  const { data: original } = await submit('first')
  assert.equal(original.reviewStatus, 'pending')
  const change = { taskId, version: live.tasks[taskId].version, changes: { reviewMode: 'executor' } }
  assert.equal((await invoke('worker', 'updateTaskPlan', change)).errCode, 'FORBIDDEN')
  assert.equal((await invoke('one', 'updateTaskPlan', change)).data.reviewMode, 'executor')
  assert.equal((await invoke('one', 'listPendingReviews', { projectId: 'p' })).data.items[0].submission.completionMode, 'manual')
  const returned = await invoke('one', 'reviewSubmission', {
    taskId, submissionId: original.submissionId, decision: 'return', comment: '补上单位'
  })
  assert.equal(returned.errCode, 0)
  const { data: next } = await submit('revised')
  assert.equal(next.versionNo, 2)
  assert.equal(next.completionMode, 'executor')
  assert.equal(next.reviewStatus, 'approved')
})

test('a legacy automatic task still starts on schedule after switching project defaults to manual', async () => {
  seed()
  live.projects.p.workflow = { preset: 'automatic', startMode: 'automatic', reviewMode: 'executor', notificationMode: 'standard' }
  task('A', 'not_started')
  const now = Date.now()
  live.tasks.A.plannedStartAt = now + 60000
  const update = { projectId: 'p', workflow: { preset: 'strict' } }
  const { data: preview } = await invoke('one', 'previewProjectWorkflow', update)
  assert.equal((await invoke('one', 'setProjectWorkflow', { ...update, ...preview })).errCode, 0)
  assert.equal((await invoke('worker', 'getTask', { taskId: 'A' })).data.reviewMode, 'executor')
  assert.equal((await tasks.runTaskAutomation(now)).started, 0)
  assert.equal((await tasks.runTaskAutomation(now + 60000)).started, 1)
  assert.equal(live.tasks.A.status, 'in_progress')
})

test('parallel executor confirmations start their common successor and notify only once', async () => {
  seed()
  live.projects.p.workflow = { preset: 'automatic', startMode: 'automatic', reviewMode: 'executor', notificationMode: 'standard' }
  task('A', 'in_progress')
  task('B', 'in_progress')
  task('C', 'not_started', ['A', 'B'])
  live.tasks.A.requireDeliveryMaterials = false
  live.tasks.B.requireDeliveryMaterials = false
  const confirm = taskId => invoke('worker', 'submitTask', { taskId, requestId: 'done', summary: '已经完成' })
  const results = await Promise.all([confirm('A'), confirm('B')])
  for (const result of results) assert.equal(result.data.reviewStatus, 'approved')
  assert.equal(live.tasks.C.status, 'in_progress')
  assert.equal((await tasks.runTaskAutomation()).started, 0)
  const events = Object.values(live.notifications).filter(row => row.type === 'task_auto_started')
  assert.deepEqual(events.map(row => row.taskId), ['C'])
})

test('executor-confirmed versions can be reconfirmed only by the assignee after prerequisites recover', async () => {
  seed()
  task('A', 'in_progress')
  task('B', 'recheck', ['A'])
  live.tasks.B.currentSubmissionId = 'self-version'
  live.task_submissions['self-version'] = {
    _id: 'self-version', taskId: 'B', submittedBy: 'worker', completionMode: 'executor', reviewStatus: 'approved'
  }
  const input = { taskId: 'B', version: 1, submissionId: 'self-version' }
  assert.equal((await invoke('worker', 'confirmTaskRecheck', input)).errCode, 'PREREQUISITES_PENDING')
  live.tasks.A.status = 'approved'
  assert.equal((await invoke('one', 'reviewSubmission', { ...input, decision: 'approve' })).errCode, 'REVIEW_CONFLICT')
  assert.equal((await invoke('worker', 'getTask', input)).data.canConfirmRecheck, true)
  assert.equal((await invoke('worker', 'confirmTaskRecheck', input)).data.status, 'approved')
  assert.equal(live.task_submissions['self-version'].reviewHistory[0].action, 'executor_recheck')
})

test('task purge leaves file references recoverable for retry and deletes them only after storage confirms', async t => {
  seed()
  task('A', 'in_progress')
  const { processDeletionJobs } = require(projectPath + 'deletion-jobs')
  const { stage, complete, submit, storage, objects } = attachmentFixture()
  const { uploadId } = await stage('document')
  await complete(uploadId)
  const { submissionId } = (await submit('submitted', uploadId)).data
  const preview = (await invoke('one', 'previewTaskRemoval', { taskId: 'A' })).data
  const input = (await invoke('one', 'deleteTask', preview)).data
  assert.equal((await invoke('one', 'purgeTask', input)).errCode, 'PURGE_NOT_DUE')
  live.tasks.A.deletedAt -= 31 * 86400000
  assert.equal((await invoke('two', 'purgeTask', input)).errCode, 'FORBIDDEN')
  const { data: job } = await invoke('one', 'purgeTask', input)
  assert.equal((await invoke('one', 'restoreTask', input)).errCode, 'PURGE_IN_PROGRESS')
  assert.equal((await invoke('worker', 'getDeletionJob', job)).errCode, 'NOT_FOUND')
  const reclaim = storage.reclaim
  t.mock.method(console, 'error', () => {})
  storage.reclaim = async () => { throw new Error('simulated storage failure') }
  const now = Date.now()
  await processDeletionJobs(storage, now)
  assert.ok(live.task_submissions[submissionId])
  assert.ok(live.task_attachment_uploads[uploadId])
  assert.equal(objects.size, 1)
  assert.equal((await invoke('one', 'getDeletionJob', job)).data.status, 'pending')
  storage.reclaim = reclaim
  for (let remaining = 0; remaining < 4; remaining++) await processDeletionJobs(storage, now + 301000)
  assert.equal(live.tasks.A, undefined)
  assert.equal(live.task_submissions[submissionId], undefined)
  assert.equal(live.task_attachment_uploads[uploadId], undefined)
  assert.equal(objects.size, 0)
  assert.equal((await invoke('one', 'purgeTask', input)).data.status, 'completed')
})

test('project purge removes its own records and a stale create retry cannot recreate it', async () => {
  seed()
  const { processDeletionJobs } = require(projectPath + 'deletion-jobs')
  const input = { requestId: 'project', name: '项目', goal: '测试' }
  const project = (await invoke('one', 'createProject', input)).data
  const { data: item } = await invoke('one', 'createTask', { projectId: project.projectId, requestId: 'draft', title: '草稿', draft: true })
  const current = (await invoke('one', 'getProject', project)).data
  const { data: deleted } = await invoke('one', 'deleteProject', current)
  live.projects[project.projectId].deletedAt -= 31 * 86400000
  const { data: job } = await invoke('one', 'purgeProject', deleted)
  const now = Date.now()
  for (let i = 0; i < 5; i++) await processDeletionJobs({ reclaim: async () => assert.fail('No files expected') }, now)
  assert.equal((await invoke('one', 'getDeletionJob', job)).data.status, 'completed')
  assert.equal(live.projects[project.projectId], undefined)
  assert.equal(live.tasks[item.taskId], undefined)
  assert.equal(live.projects.p._id, 'p')
  assert.equal((await invoke('one', 'createProject', input)).errCode, 'RECORD_PURGED')
})
