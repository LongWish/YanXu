const assert = require('node:assert/strict')
const fs = require('node:fs')
const { createRequire } = require('node:module')
const test = require('node:test')
const { compileFunction } = require('node:vm')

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
      const rows = Object.values(tables[name]).filter(row => Object.entries(filter).every(([key, value]) => {
        if (value?.in) return value.in.includes(row[key])
        return Array.isArray(row[key]) ? row[key].includes(value) : row[key] === value
      }))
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
  command: { in: values => ({ in: values }) },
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
const { identifier } = require(projectPath + 'db')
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
    projects: { p: { _id: 'p', name: '实验汇报', dueAt: 9000, revision: 0 } },
    project_members: {}, tasks: {}, task_submissions: {}, notifications: {}
  }
  for (const [uid, role] of [['one', 'owner'], ['two', 'admin'], ['worker', 'member']]) {
    live.project_members[identifier('p', uid)] = { role }
  }
  conflictCount = 0
  queryLog = []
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
