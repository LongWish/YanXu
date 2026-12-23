const {
  activeRecord, all, command, db, ensure, getDoc, hash, identifier, idList, member, page, projectWrite,
  isActiveMember, requireActiveProject, requiredText, restoreWindow, timestamp
} = require('./db')
const { consumeUploads, createAttachmentMethods, requireAttachmentCount, submissionAttachmentViews } = require('./attachments')
const { canStartAutomatically, checkTaskWorkflow, taskModes, taskWorkflow, taskWorkflowFields, taskWorkflowInput,
  workflowOf } = require('./workflow')
const { requireReusableTarget } = require('./deletion-jobs')
const { isProjectCompleted } = require('./project-completion')

const managers = ['owner', 'admin']
const activeStates = ['not_started', 'in_progress', 'changes_requested']
const reviewStates = ['pending_review', 'recheck']
const reviewerFields = ['reviewerUids', 'reviewerUid']
const day = 86400000
const beijingOffset = 8 * 3600000

function graphOf(projectId) {
  return all('tasks', { projectId, deletedAt: activeRecord() }).then(rows => new Map(rows.map(row => [row._id, row])))
}

async function loadPrerequisites(tasks) {
  const pending = tasks.filter(task => hasBlockingPrerequisites(task) && task.prerequisiteIds.length)
  const ids = [...new Set(pending.flatMap(task => task.prerequisiteIds))]
  const prerequisites = new Map()
  if (!ids.length) return prerequisites

  const projectIds = [...new Set(pending.map(task => task.projectId))]
  const batchSize = 100
  for (let offset = 0; offset < ids.length; offset += batchSize) {
    const batch = ids.slice(offset, offset + batchSize)
    const { data } = await db.collection('tasks')
      .where({ _id: command.in(batch), projectId: command.in(projectIds), deletedAt: activeRecord() })
      .field({ _id: true, projectId: true, status: true })
      .limit(batch.length)
      .get()
    for (const task of data) prerequisites.set(task._id, task)
  }
  return prerequisites
}

function waitingOn(task, graph) {
  return task.prerequisiteIds.filter(id => {
    const prerequisite = graph.get(id)
    return !prerequisite || prerequisite.deletedAt || prerequisite.projectId !== task.projectId || prerequisite.status !== 'approved'
  })
}

function hasBlockingPrerequisites(task) {
  return activeStates.includes(task.status) || reviewStates.includes(task.status)
}

function taskView(project, task, graph, now = Date.now()) {
  const waiting = hasBlockingPrerequisites(task) ? waitingOn(task, graph) : []
  let status = task.status
  if (status === 'not_started') {
    status = waiting.length ? 'waiting' : task.plannedStartAt > now ? 'scheduled' : 'ready'
  }
  const { _id, createFingerprint, deletedAt, deletedBy, detachedSuccessorIds, ...fields } = task
  const reviewerUids = configuredReviewerUids(task)
  return {
    ...fields,
    ...taskWorkflow(project, task),
    requireDeliveryMaterials: task.requireDeliveryMaterials !== false,
    reviewerUids,
    reviewerUid: reviewerUids.length === 1 ? reviewerUids[0] : null,
    taskId: _id,
    referenceFromIds: task.referenceFromIds ?? [],
    status,
    blockingTaskIds: waiting,
    overdue: activeStates.includes(task.status) && task.dueAt < now
  }
}

function connectionCycle(graph, from, to, includeReferences = false) {
  const nextInCycle = new Map([[from, null]])
  const pending = [from]
  for (const id of pending) {
    if (id === to) {
      const cycle = [to]
      for (let next = nextInCycle.get(to); next !== null; next = nextInCycle.get(next)) cycle.push(next)
      cycle.push(to)
      return cycle
    }
    const task = graph.get(id)
    const references = includeReferences ? task?.referenceFromIds ?? [] : []
    for (const parent of [...(task?.prerequisiteIds ?? []), ...references]) {
      if (!graph.has(parent) || nextInCycle.has(parent)) continue
      nextInCycle.set(parent, id)
      pending.push(parent)
    }
  }
  return null
}

function ensureNetworkEdge(graph, from, to) {
  const cycle = connectionCycle(graph, from, to, true)
  ensure(!cycle, 'GRAPH_CYCLE', '工作网络连线形成循环', { cycle })
}

function dependencies(ids, graph, taskId) {
  const existing = new Set(graph.get(taskId)?.prerequisiteIds ?? [])
  for (const id of ids) {
    ensure(id !== taskId, 'DEPENDENCY_CYCLE', '任务不能依赖自身', { cycle: [taskId, taskId] })
    ensure(graph.has(id), 'INVALID_INPUT', '前置任务必须属于同一项目')
    const cycle = connectionCycle(graph, id, taskId)
    ensure(!cycle, 'DEPENDENCY_CYCLE', '任务依赖形成循环', { cycle })
    if (!existing.has(id)) ensureNetworkEdge(graph, id, taskId)
  }
  return ids
}

function checkRestoredEdges(graph, task) {
  graph.set(task._id, task)
  for (const from of [...task.prerequisiteIds, ...(task.referenceFromIds ?? [])]) {
    if (graph.has(from)) ensureNetworkEdge(graph, from, task._id)
  }
  for (const next of graph.values()) {
    if (next.referenceFromIds?.includes(task._id)) ensureNetworkEdge(graph, task._id, next._id)
  }
}

async function transactionPrerequisites(transaction, ids, graph = new Map()) {
  for (const id of ids) {
    if (!graph.has(id)) graph.set(id, await getDoc(transaction, 'tasks', id))
  }
  return graph
}

async function notify(transaction, task, recipientUid, type, revision, submissionId) {
  const project = await getDoc(transaction, 'projects', task.projectId)
  if (workflowOf(project).notificationMode === 'off') return
  const eventKey = [task._id, type, revision].join(':')
  const record = {
    _id: identifier(recipientUid, eventKey),
    recipientUid, type, eventKey, projectId: task.projectId, taskId: task._id,
    createdAt: Date.now()
  }
  if (submissionId) record.submissionId = submissionId
  await transaction.collection('notifications').add(record)
}

async function notifyReassignment(transaction, task, assigneeUid, revision) {
  if (task.assigneeUid === assigneeUid) return
  for (const recipient of [task.assigneeUid, assigneeUid]) {
    await notify(transaction, task, recipient, 'task_reassigned', revision)
  }
}

function readTask(source, taskId, includeDeleted = false) {
  return getDoc(source, 'tasks', taskId).then(task => {
    ensure(task && (includeDeleted || !task.deletedAt), 'NOT_FOUND', '任务不存在或已删除')
    return task
  })
}

async function taskWrite(uid, input, operation, { includeDeleted = false } = {}) {
  const taskId = requiredText(input.taskId, '任务 ID', 128)
  const initial = await readTask(db, taskId, includeDeleted)
  await member(db, initial.projectId, uid)
  return projectWrite(initial.projectId, async (transaction, project) => {
    const task = await readTask(transaction, taskId, includeDeleted)
    const actor = await member(transaction, task.projectId, uid)
    return operation(transaction, project, task, actor)
  })
}

function requireAssignee(task, uid) {
  ensure(task.assigneeUid === uid, 'FORBIDDEN', '只有任务执行人可执行此操作')
}

function requireManager(actor) {
  ensure(managers.includes(actor.role), 'FORBIDDEN', '需要组长或管理员权限')
}

function draftText(value, field, maxLength) {
  if (value == null || (typeof value === 'string' && !value.trim())) return ''
  return requiredText(value, field, maxLength)
}

function deliveryRequirement(value) {
  ensure(typeof value === 'boolean', 'INVALID_INPUT', '交付材料设置需为布尔值')
  return value
}

function checkDeadline(dueAt, project) {
  ensure(project.dueAt == null || dueAt <= project.dueAt, 'DEADLINE_CONFLICT', '任务截止时间晚于项目截止时间')
}

function plannedStart(value) {
  return value === null ? null : timestamp(value, '计划开始时间')
}

function checkSchedule(plannedStartAt, dueAt) {
  ensure(plannedStartAt == null || dueAt == null || plannedStartAt < dueAt,
    'INVALID_INPUT', '计划开始时间必须早于任务截止时间')
}

function configuredReviewerUids(task) {
  return task.reviewerUids ?? (task.reviewerUid ? [task.reviewerUid] : [])
}

function reviewerInput(input) {
  if (input.reviewerUids !== undefined) {
    ensure(input.reviewerUid === undefined, 'INVALID_INPUT', '请只传一种审核人字段')
    return idList(input.reviewerUids, '审核人').sort()
  }
  if (input.reviewerUid === undefined) return undefined
  return input.reviewerUid === null ? [] : [requiredText(input.reviewerUid, '审核人', 128)]
}

async function checkReviewers(transaction, projectId, reviewerUids, ...excluded) {
  ensure(!reviewerUids.some(uid => excluded.includes(uid)), 'INVALID_INPUT', '任务执行人和成果提交人须回避审核')
  for (const uid of reviewerUids) {
    await member(transaction, projectId, uid, managers)
  }
}

async function effectiveReviewerUids(source, task, submitter, membershipCache = new Map()) {
  const eligible = []
  for (const uid of configuredReviewerUids(task)) {
    if (uid === task.assigneeUid || uid === submitter) continue
    const id = identifier(task.projectId, uid)
    if (!membershipCache.has(id)) membershipCache.set(id, getDoc(source, 'project_members', id))
    const row = await membershipCache.get(id)
    if (isActiveMember(row) && managers.includes(row.role)) eligible.push(uid)
  }
  return eligible
}

function reviewAvailability(uid, task, submission, reviewerUids, blockingTaskIds) {
  return {
    effectiveReviewerUids: reviewerUids,
    effectiveReviewerUid: reviewerUids.length === 1 ? reviewerUids[0] : null,
    canReview: blockingTaskIds.length === 0 && acceptsReview(task, submission) &&
      submission.submittedBy !== uid && (!reviewerUids.length || reviewerUids.includes(uid))
  }
}

function checkPrerequisites(ids, graph, projectId, draft) {
  ensure(ids.every(id => graph.get(id)?.projectId === projectId && !graph.get(id).deletedAt),
    'INVALID_INPUT', '前置任务必须属于同一项目')
  if (!draft) {
    const blockingTaskIds = ids.filter(id => graph.get(id).status === 'draft')
    ensure(!blockingTaskIds.length, 'PREREQUISITES_UNPUBLISHED', '请先发布前置任务', { blockingTaskIds })
  }
}

async function patchTask(transaction, task, fields) {
  const patch = { ...fields, version: task.version + 1, updatedAt: Date.now() }
  // Replace the whole review event. A nested update cannot merge into null on Alipay Cloud.
  const update = patch.recheck == null ? patch : { ...patch, recheck: command.set(patch.recheck) }
  await transaction.collection('tasks').doc(task._id).update(update)
  return { ...task, ...patch }
}

async function startAutomatically(transaction, project, task, graph, now = Date.now()) {
  if (!canStartAutomatically(project, task, graph, now)) return task
  const assignee = await getDoc(transaction, 'project_members', identifier(task.projectId, task.assigneeUid))
  if (!isActiveMember(assignee)) return task
  const updated = await patchTask(transaction, task, { status: 'in_progress', startedAt: now })
  await notify(transaction, updated, updated.assigneeUid, 'task_auto_started', project.revision)
  return updated
}

async function advanceSuccessors(transaction, project, completed) {
  const successors = await all('tasks', {
    projectId: completed.projectId, deletedAt: activeRecord(), status: 'not_started', prerequisiteIds: completed._id
  })
  const graph = new Map([[completed._id, completed]])
  for (const { _id } of successors) {
    const next = await getDoc(transaction, 'tasks', _id)
    if (!next || next.deletedAt || next.projectId !== completed.projectId || next.status !== 'not_started' ||
        !next.prerequisiteIds.includes(completed._id)) continue
    await transactionPrerequisites(transaction, next.prerequisiteIds, graph)
    if (taskWorkflow(project, next).startMode === 'automatic') await startAutomatically(transaction, project, next, graph)
    else if (!waitingOn(next, graph).length) {
      await notify(transaction, next, next.assigneeUid, 'task_unlocked', project.revision)
    }
  }
}

async function runTaskAutomation(now = Date.now()) {
  const pending = { deletedAt: activeRecord(), status: 'not_started',
    plannedStartAt: command.or(command.exists(false), command.eq(null), command.lte(now)) }
  const [explicitTasks, automaticDefaults, legacyAutomatic] = await Promise.all([
    all('tasks', { ...pending, startMode: 'automatic' }),
    all('projects', { deletedAt: activeRecord(), 'workflow.startMode': 'automatic', legacyTaskWorkflow: command.exists(false) }),
    all('projects', { deletedAt: activeRecord(), 'legacyTaskWorkflow.startMode': 'automatic' })
  ])
  const legacyProjects = new Map([...automaticDefaults, ...legacyAutomatic].map(project => [project._id, project]))
  const explicitByProject = new Map()
  for (const task of explicitTasks) {
    if (!explicitByProject.has(task.projectId)) explicitByProject.set(task.projectId, [])
    explicitByProject.get(task.projectId).push(task)
  }
  const projectIds = new Set([...explicitByProject.keys(), ...legacyProjects.keys()])
  let started = 0
  let failed = 0
  for (const projectId of projectIds) {
    try {
      const project = legacyProjects.get(projectId) ?? await getDoc(db, 'projects', projectId)
      if (!project || project.deletedAt) continue
      const legacyTasks = legacyProjects.has(projectId)
        ? await all('tasks', { ...pending, projectId, startMode: command.exists(false) }) : []
      const tasks = [...(explicitByProject.get(projectId) ?? []), ...legacyTasks]
      const prerequisites = await loadPrerequisites(tasks)
      const candidates = tasks.filter(task => canStartAutomatically(project, task, prerequisites, now)).slice(0, 20)
      if (!candidates.length) continue
      started += await projectWrite(projectId, async (transaction, current) => {
        if (current.deletedAt) return 0
        let count = 0
        for (const { _id } of candidates) {
          const task = await getDoc(transaction, 'tasks', _id)
          if (!task || task.projectId !== current._id) continue
          const graph = await transactionPrerequisites(transaction, task.prerequisiteIds)
          const result = await startAutomatically(transaction, current, task, graph, now)
          if (result !== task) count++
        }
        return count
      }, { includeDeleted: true })
    } catch (error) {
      if (error.code === 'NOT_FOUND') continue
      failed++
      console.error('YanXu workflow start retry', projectId, error.errCode || error.code || error.name)
    }
  }
  return { started, failed }
}

function submissionView(row) {
  const { _id, requestId, statusBeforeSubmission, attachments, attachmentRemovals, ...fields } = row
  return { ...fields, completionMode: row.completionMode ?? 'manual',
    attachments: submissionAttachmentViews({ attachments, attachmentRemovals }), submissionId: _id }
}

function statusAfterWithdrawal(submission) {
  // Before withdrawals existed, a second submission was only possible after a return.
  return submission.statusBeforeSubmission ?? (submission.versionNo > 1 ? 'changes_requested' : 'in_progress')
}

function dayStart(now) {
  return Math.floor((now + beijingOffset) / day) * day - beijingOffset
}

function dateStart(date) {
  ensure(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date),
    'INVALID_INPUT', '日期格式需为 YYYY-MM-DD')
  const value = Date.parse(date + 'T00:00:00+08:00')
  ensure(Number.isFinite(value) && new Date(value + beijingOffset).toISOString().slice(0, 10) === date,
    'INVALID_INPUT', '日期无效')
  return value
}

function reviewChangeInput(input) {
  const action = input.action
  ensure(['revoke_acceptance', 'update_review_basis'].includes(action), 'INVALID_INPUT', '复核变更类型无效')
  if (action === 'revoke_acceptance') return { action }
  if (input.prerequisiteChange !== undefined) {
    const link = input.prerequisiteChange
    ensure(!input.changes && link && typeof link.present === 'boolean', 'INVALID_INPUT', '请指定要添加或移除的前置关系')
    return { action, prerequisiteChange: {
      fromTaskId: requiredText(link.fromTaskId, '前置任务 ID', 128), present: link.present
    } }
  }
  const changes = input.changes
  ensure(changes && typeof changes === 'object' && !Array.isArray(changes) && Object.keys(changes).length &&
    Object.keys(changes).every(key => ['deliverable', 'acceptanceCriteria', 'prerequisiteIds'].includes(key)),
  'INVALID_INPUT', '复核变更需包含交付物、验收要求或完整前置列表')
  const fields = {}
  for (const key of ['deliverable', 'acceptanceCriteria']) {
    if (key in changes) fields[key] = requiredText(changes[key], key, 4000)
  }
  if ('prerequisiteIds' in changes) fields.prerequisiteIds = idList(changes.prerequisiteIds, '前置任务').sort()
  return { action, changes: fields }
}

function reviewChangePlan(project, revision, task, graph, actor, change) {
  const { action, prerequisiteChange } = change
  let { changes = {} } = change
  const revoke = action === 'revoke_acceptance'
  ensure(task.status === 'approved' || (!revoke && reviewStates.includes(task.status)),
    'TASK_LOCKED', '当前任务状态无法执行此复核变更')
  ensure(task.currentSubmissionId, 'REVIEW_CONFLICT', '当前任务没有可处理的成果版本')
  if (prerequisiteChange) {
    const { fromTaskId, present } = prerequisiteChange
    ensure(task.prerequisiteIds.includes(fromTaskId) !== present, 'NO_CHANGES',
      present ? '这条前置关系已存在' : '这条前置关系已移除')
    const prerequisiteIds = present ? [...task.prerequisiteIds, fromTaskId] : task.prerequisiteIds.filter(id => id !== fromTaskId)
    changes = { prerequisiteIds: prerequisiteIds.sort() }
  }
  if (changes.prerequisiteIds) {
    dependencies(changes.prerequisiteIds, graph, task._id)
    checkPrerequisites(changes.prerequisiteIds, graph, task.projectId, false)
  }
  const before = key => key === 'prerequisiteIds' ? [...task.prerequisiteIds].sort() : task[key]
  const details = Object.entries(changes).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(before(key)))
    .map(([field, to]) => ({ field, from: before(field), to }))
  ensure(revoke || details.length, 'NO_CHANGES', '交付要求和前置关系没有变化')

  const recheckPolicy = project.recheckPolicy ?? 'preserve'
  const successors = new Map()
  for (const row of graph.values()) {
    for (const id of row.prerequisiteIds) {
      if (!successors.has(id)) successors.set(id, [])
      successors.get(id).push(row)
    }
  }
  // A preserved approval remains a valid prerequisite, so its downstream work is unaffected.
  const sourceStatus = revoke ? 'changes_requested'
    : task.status === 'approved' && recheckPolicy === 'preserve' ? 'approved' : 'recheck'
  const projected = new Map(graph)
  projected.set(task._id, { ...task, ...changes, status: sourceStatus })
  const visited = new Set([task._id])
  const queue = sourceStatus === 'approved' ? [] : [task._id]
  const affected = []
  for (let i = 0; i < queue.length; i++) {
    for (const next of successors.get(queue[i]) ?? []) {
      if (visited.has(next._id)) continue
      visited.add(next._id)
      if (next.status === 'draft') continue
      const status = (next.status === 'approved' && recheckPolicy !== 'preserve') ||
        next.status === 'pending_review' ? 'recheck' : next.status
      if (status !== next.status) projected.set(next._id, { ...next, status })
      affected.push(next)
      // Only a newly invalidated approval changes the prerequisites of its own successors.
      if (next.status === 'approved' && status === 'recheck') queue.push(next._id)
    }
  }
  const requiresOwner = recheckPolicy === 'owner_confirmation'
  const now = Date.now()
  const impacts = [task, ...affected].map(row => {
    const previous = taskView(project, row, graph, now)
    const after = taskView(project, projected.get(row._id), projected, now)
    return {
      taskId: row._id, title: row.title, submissionId: row.currentSubmissionId ?? null,
      fromStatus: previous.status, toStatus: after.status, blockingTaskIds: after.blockingTaskIds
    }
  })
  // The display can move from scheduled to ready as time passes without a project write.
  const confirmedEffects = impacts.map(({ taskId, submissionId, blockingTaskIds }) => [
    taskId, submissionId, graph.get(taskId).status, projected.get(taskId).status, [...blockingTaskIds].sort()
  ]).sort(([left], [right]) => left.localeCompare(right))
  return {
    revision, recheckPolicy, requiresOwner, canConfirm: !requiresOwner || actor.role === 'owner',
    confirmation: hash(JSON.stringify([project._id, revision, task._id, recheckPolicy, change, details, confirmedEffects])), impacts, details
  }
}

async function requirePrerequisites(transaction, task) {
  const graph = await transactionPrerequisites(transaction, task.prerequisiteIds)
  const blockingTaskIds = waitingOn(task, graph)
  ensure(!blockingTaskIds.length, 'PREREQUISITES_PENDING', '仍有前置任务未通过', { blockingTaskIds })
  return graph
}

async function requireSubmissionReady(transaction, task, uid) {
  requireAssignee(task, uid)
  ensure(['in_progress', 'changes_requested'].includes(task.status), 'TASK_LOCKED', '当前状态无法提交成果')
  await requirePrerequisites(transaction, task)
}

function deletedTaskView(task) {
  return { taskId: task._id, title: task.title, version: task.version, status: task.status,
    deletedAt: task.deletedAt, deletedBy: task.deletedBy, restoreUntil: task.deletedAt + restoreWindow,
    detachedSuccessorIds: task.detachedSuccessorIds ?? [], purgeJobId: task.purgeJobId ?? null }
}

function removalImpact(task, graph, action) {
  const withdrawing = action === 'withdraw_publication'
  const successors = Array.from(graph.values()).filter(row => row.prerequisiteIds.includes(task._id) &&
    (!withdrawing || row.status !== 'draft'))
  const describe = ({ _id, title, status }) => ({ taskId: _id, title, status })
  const blocked = successors.filter(row => !['draft', 'not_started'].includes(row.status))
  const taskLocked = withdrawing && (task.status !== 'not_started' || task.submissionCount > 0)
  return { successors: successors.map(describe), blockingTasks: blocked.map(describe), taskLocked }
}

function removalConfirmation(uid, task, revision, action) {
  return identifier('task-removal', uid, task._id, task.version, revision, action)
}

async function removeTask(uid, input, action) {
  return taskWrite(uid, input, async (transaction, project, task, actor) => {
    requireManager(actor)
    ensure(task.version === input.version && project.revision - 1 === input.revision &&
      input.confirmation === removalConfirmation(uid, task, input.revision, action),
      'TASK_REMOVAL_STALE', '任务或项目已更新，请重新预览')
    const graph = await graphOf(task.projectId)
    const impact = removalImpact(task, graph, action)
    ensure(!impact.taskLocked, 'TASK_LOCKED', '只有尚未开工的已派发任务可以撤回')
    ensure(!impact.blockingTasks.length, 'TASK_SUCCESSORS_LOCKED', '存在已开工或进入审核流程的后续任务',
      { tasks: impact.blockingTasks })

    for (const { taskId } of impact.successors) {
      const next = await readTask(transaction, taskId)
      const prerequisites = next.prerequisiteIds.filter(id => id !== task._id)
      const updated = await patchTask(transaction, next, { prerequisiteIds: prerequisites })
      if (next.status === 'draft') continue
      await notify(transaction, updated, updated.assigneeUid, 'dependencies_changed', project.revision)
      if (taskWorkflow(project, updated).startMode === 'automatic') await startAutomatically(transaction, project, updated, graph)
      else if (waitingOn(next, graph).length && !waitingOn(updated, graph).length) {
        await notify(transaction, updated, updated.assigneeUid, 'task_unlocked', project.revision)
      }
    }

    if (action === 'withdraw_publication') {
      const updated = await patchTask(transaction, task, { status: 'draft' })
      return { ...taskView(project, updated, graph), detachedSuccessorIds: impact.successors.map(row => row.taskId) }
    }
    const updated = await patchTask(transaction, task, { deletedAt: Date.now(), deletedBy: uid,
      detachedSuccessorIds: impact.successors.map(row => row.taskId) })
    return deletedTaskView(updated)
  })
}

function acceptsReview(task, submission) {
  return submission?.taskId === task._id && submission.completionMode !== 'executor' && (submission.reviewStatus === 'pending' ||
    (task.status === 'recheck' && submission.reviewStatus === 'approved'))
}

module.exports = {
  runTaskAutomation,
  ...createAttachmentMethods({ taskWrite, readTask, requireSubmissionReady }),

  async previewTaskRemoval(uid, input) {
    const action = input.action ?? 'delete'
    ensure(['delete', 'withdraw_publication'].includes(action), 'INVALID_INPUT', '任务操作类型无效')
    const task = await readTask(db, requiredText(input.taskId, '任务 ID', 128))
    const actor = await member(db, task.projectId, uid)
    requireManager(actor)
    const project = await getDoc(db, 'projects', task.projectId)
    const graph = await graphOf(task.projectId)
    ensure(graph.get(task._id)?.version === task.version && !project.deletedAt &&
      (await getDoc(db, 'projects', task.projectId))?.revision === project.revision,
    'TASK_REMOVAL_STALE', '任务或项目已更新，请重新预览')
    const impact = removalImpact(task, graph, action)
    return { action, taskId: task._id, version: task.version, revision: project.revision,
      confirmation: removalConfirmation(uid, task, project.revision, action),
      canConfirm: !impact.taskLocked && !impact.blockingTasks.length, ...impact }
  },

  async deleteTask(uid, input) {
    return removeTask(uid, input, 'delete')
  },

  async withdrawTaskPublication(uid, input) {
    return removeTask(uid, input, 'withdraw_publication')
  },

  async listDeletedTasks(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    requireManager(await member(db, projectId, uid))
    const result = await page('tasks', { projectId, deletedAt: command.gt(0) }, input, [['deletedAt', 'desc']])
    return { ...result, items: result.items.map(deletedTaskView) }
  },

  async restoreTask(uid, input) {
    const reconnect = idList(input.reconnectSuccessorIds ?? [], '恢复的后继连线')
    return taskWrite(uid, input, async (transaction, project, task, actor) => {
      requireManager(actor)
      ensure(task.deletedAt, 'TASK_NOT_DELETED', '任务不在回收站')
      ensure(!task.purgeJobId, 'PURGE_IN_PROGRESS', '任务正在永久清理')
      ensure(task.version === input.version, 'VERSION_CONFLICT', '任务已被更新，请刷新')
      ensure(Date.now() < task.deletedAt + restoreWindow, 'RESTORE_EXPIRED', '任务已超过可恢复期限')
      const graph = await transactionPrerequisites(transaction, task.prerequisiteIds)
      const draft = task.status === 'draft'
      const unavailable = task.prerequisiteIds.filter(id => {
        const predecessor = graph.get(id)
        return predecessor?.projectId !== task.projectId || predecessor.deletedAt ||
          (!draft && predecessor.status === 'draft') || (task.status === 'approved' && predecessor.status !== 'approved')
      })
      ensure(!unavailable.length, 'TASK_RESTORE_PREREQUISITES', '请先恢复可用的前置任务', { taskIds: unavailable })

      const fields = { deletedAt: null, deletedBy: null, detachedSuccessorIds: [] }
      if (!draft && task.status !== 'approved') {
        const assigneeUid = input.assigneeUid === undefined ? task.assigneeUid
          : requiredText(input.assigneeUid, '任务执行人', 128)
        const assignee = await getDoc(transaction, 'project_members', identifier(task.projectId, assigneeUid))
        ensure(isActiveMember(assignee), 'TASK_RESTORE_ASSIGNEE', '任务执行人已离组，请指定当前成员')
        if (configuredReviewerUids(task).includes(assigneeUid)) {
          const submission = reviewStates.includes(task.status) && task.currentSubmissionId
            ? await getDoc(transaction, 'task_submissions', task.currentSubmissionId) : null
          ensure(taskWorkflow(project, task).reviewMode === 'executor' && !acceptsReview(task, submission),
            'INVALID_INPUT', '任务执行人须回避审核')
        }
        fields.assigneeUid = assigneeUid
        fields.dueAt = input.dueAt === undefined ? task.dueAt : timestamp(input.dueAt)
        checkDeadline(fields.dueAt, project)
        checkSchedule(task.plannedStartAt, fields.dueAt)
      } else {
        ensure(input.assigneeUid === undefined && input.dueAt === undefined, 'INVALID_INPUT', '请在恢复后通过任务设置编辑')
        if (!draft) checkDeadline(task.dueAt, project)
      }
      const activeGraph = await graphOf(task.projectId)
      checkRestoredEdges(activeGraph, task)
      const updated = await patchTask(transaction, task, fields)
      const detachedSuccessorIds = task.detachedSuccessorIds ?? []
      if (reconnect.length) {
        activeGraph.set(task._id, updated)
        for (const id of reconnect) {
          const next = activeGraph.get(id)
          ensure(detachedSuccessorIds.includes(id) && next && ['draft', 'not_started'].includes(next.status) &&
            (!draft || next.status === 'draft'), 'TASK_RESTORE_SUCCESSOR', '无法恢复此后继连线', { taskId: id })
          dependencies([task._id], activeGraph, id)
          const restored = await patchTask(transaction, next, { prerequisiteIds: [...next.prerequisiteIds, task._id] })
          activeGraph.set(id, restored)
          if (next.status !== 'draft') {
            await notify(transaction, restored, restored.assigneeUid, 'dependencies_changed', project.revision)
          }
        }
      }
      if (updated.assigneeUid !== task.assigneeUid) await notifyReassignment(transaction, task, updated.assigneeUid, project.revision)
      const restored = await startAutomatically(transaction, project, updated, graph)
      return { ...taskView(project, restored, graph), detachedSuccessorIds: detachedSuccessorIds.filter(id => !reconnect.includes(id)) }
    }, { includeDeleted: true })
  },

  async createTask(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const requestId = input.requestId === undefined ? null : requiredText(input.requestId, '请求标识', 128)
    ensure(input.draft === undefined || typeof input.draft === 'boolean', 'INVALID_INPUT', '草稿参数需为布尔值')
    const draft = input.draft === true
    const text = draft ? draftText : requiredText
    const dueAt = draft && input.dueAt == null ? null : timestamp(input.dueAt)
    const assigneeUid = draft || input.assigneeUid === undefined
      ? draftText(input.assigneeUid, '任务执行人', 128) || null : text(input.assigneeUid, '任务执行人', 128)
    const fields = {
      title: requiredText(input.title, '任务名称', 200),
      deliverable: text(input.deliverable, '交付物', 4000),
      acceptanceCriteria: text(input.acceptanceCriteria, '验收要求', 4000),
      ...taskWorkflowInput(input)
    }
    if (input.plannedStartAt !== undefined) fields.plannedStartAt = plannedStart(input.plannedStartAt)
    if (input.requireDeliveryMaterials !== undefined) fields.requireDeliveryMaterials = deliveryRequirement(input.requireDeliveryMaterials)
    const reviewerUids = reviewerInput(input)
    const prerequisiteIds = idList(input.prerequisiteIds ?? [], '前置任务')
    const taskId = requestId && identifier('createTask', projectId, uid, requestId)
    // Preserve fingerprints of create requests that used the old single-reviewer field.
    const fingerprintFields = input.reviewerUid !== undefined ? { ...fields, reviewerUid: reviewerUids[0] ?? null }
      : reviewerUids !== undefined ? { ...fields, reviewerUids } : fields
    const signature = [fingerprintFields, assigneeUid, dueAt, [...prerequisiteIds].sort()]
    if (draft) signature.push('draft')
    const createFingerprint = taskId && hash(JSON.stringify(signature))
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, managers)
      if (taskId) {
        const existing = await getDoc(transaction, 'tasks', taskId)
        if (existing) {
          ensure(!existing.deletedAt, 'TASK_DELETED', '任务已删除，请从回收站恢复')
          ensure(existing.createFingerprint === createFingerprint,
            'REQUEST_CONFLICT', '请求标识已用于其他任务内容')
          return taskView(project, existing, await transactionPrerequisites(transaction, existing.prerequisiteIds))
        }
        await requireReusableTarget('task', taskId)
      }
      const workflow = taskModes({ ...workflowOf(project), ...fields })
      checkTaskWorkflow(project, workflow)
      const effectiveAssignee = assigneeUid ?? (workflowOf(project).preset === 'personal' ? uid : null)
      if (!draft) requiredText(effectiveAssignee, '任务执行人', 128)
      if (effectiveAssignee) await member(transaction, projectId, effectiveAssignee)
      checkSchedule(fields.plannedStartAt, dueAt)
      await checkReviewers(transaction, projectId, reviewerUids ?? [], workflow.reviewMode === 'manual' ? effectiveAssignee : null)
      if (!draft) checkDeadline(dueAt, project)
      ensure(!taskId || !prerequisiteIds.includes(taskId), 'DEPENDENCY_CYCLE', '任务不能依赖自身',
        taskId && { cycle: [taskId, taskId] })
      const graph = await transactionPrerequisites(transaction, prerequisiteIds)
      checkPrerequisites(prerequisiteIds, graph, projectId, draft)
      const task = {
        ...(taskId ? { _id: taskId, createFingerprint } : {}),
        ...fields, ...workflow, projectId, assigneeUid: effectiveAssignee, dueAt, prerequisiteIds, reviewerUids: reviewerUids ?? [],
        status: draft ? 'draft' : 'not_started', version: 1, submissionCount: 0, updatedAt: Date.now()
      }
      const { id } = await transaction.collection('tasks').add(task)
      task._id = taskId || id
      if (!draft) await notify(transaction, task, effectiveAssignee, 'task_assigned', project.revision)
      return taskView(project, await startAutomatically(transaction, project, task, graph), graph)
    })
  },

  async publishTask(uid, input) {
    return taskWrite(uid, input, async (transaction, project, task, actor) => {
      requireManager(actor)
      ensure(task.version === input.version, 'VERSION_CONFLICT', '任务已被更新，请刷新')
      ensure(task.status === 'draft', 'TASK_LOCKED', '只有草稿可以发布')
      ensure(task.dueAt != null, 'INVALID_INPUT', '发布前请填写截止时间')
      await member(transaction, task.projectId, requiredText(task.assigneeUid, '任务执行人', 128))
      checkDeadline(timestamp(task.dueAt), project)
      checkSchedule(task.plannedStartAt, task.dueAt)
      if (taskWorkflow(project, task).reviewMode === 'manual') {
        await checkReviewers(transaction, task.projectId, configuredReviewerUids(task), task.assigneeUid)
      }
      requiredText(task.deliverable, '交付物', 4000)
      requiredText(task.acceptanceCriteria, '验收要求', 4000)
      const graph = await transactionPrerequisites(transaction, task.prerequisiteIds)
      checkPrerequisites(task.prerequisiteIds, graph, task.projectId, false)
      const updated = await patchTask(transaction, task, { status: 'not_started' })
      await notify(transaction, updated, updated.assigneeUid, 'task_assigned', project.revision)
      return taskView(project, await startAutomatically(transaction, project, updated, graph), graph)
    })
  },

  async setTaskReference(uid, input) {
    const fromTaskId = requiredText(input.fromTaskId, '来源任务 ID', 128)
    const toTaskId = requiredText(input.toTaskId, '目标任务 ID', 128)
    const { present } = input
    ensure(typeof present === 'boolean', 'INVALID_INPUT', '标记是否保留需为布尔值')
    ensure(fromTaskId !== toTaskId, 'INVALID_INPUT', '任务不能关联自身')
    return taskWrite(uid, { taskId: toTaskId }, async (transaction, _project, target, actor) => {
      requireManager(actor)
      const source = await readTask(transaction, fromTaskId, !present)
      ensure(source.projectId === target.projectId, 'INVALID_INPUT', '关联标记的两个任务必须属于同一项目')
      const previous = target.referenceFromIds ?? []
      if (previous.includes(fromTaskId) === present) return { taskId: toTaskId, referenceFromIds: previous }
      if (present) {
        ensure(target.status === 'approved', 'REFERENCE_TARGET_CHANGED', '目标任务当前不是已通过，请刷新后重新确认要添加的关系')
        ensure(source.status !== 'draft', 'INVALID_INPUT', '来源任务发布后才可以添加关联标记')
        ensure(!target.prerequisiteIds.includes(fromTaskId), 'REFERENCE_EXISTS_AS_DEPENDENCY', '这两个任务已有同方向的前置关系')
        const graph = await graphOf(target.projectId)
        graph.set(fromTaskId, source).set(toTaskId, target)
        ensureNetworkEdge(graph, fromTaskId, toTaskId)
      }
      const referenceFromIds = present ? [...previous, fromTaskId] : previous.filter(id => id !== fromTaskId)
      await transaction.collection('tasks').doc(toTaskId).update({ referenceFromIds })
      return { taskId: toTaskId, referenceFromIds }
    })
  },

  async updateTaskPlan(uid, input) {
    return taskWrite(uid, input, async (transaction, project, task, actor) => {
      requireManager(actor)
      ensure(task.version === input.version, 'VERSION_CONFLICT', '任务已被更新，请刷新')
      const draft = task.status === 'draft'
      const changes = input.changes
      const editable = ['assigneeUid', 'dueAt', 'deliverable', 'acceptanceCriteria', 'prerequisiteIds',
        'plannedStartAt', 'requireDeliveryMaterials', ...reviewerFields, ...taskWorkflowFields]
      if (draft) editable.push('title')
      ensure(changes && typeof changes === 'object' && !Array.isArray(changes) &&
        Object.keys(changes).length > 0 && Object.keys(changes).every(key => editable.includes(key)),
      'INVALID_INPUT', '任务计划字段不正确')
      const keys = Object.keys(changes)
      const reviewAndWorkflow = [...reviewerFields, ...taskWorkflowFields]
      if (reviewStates.includes(task.status)) {
        ensure(keys.every(key => reviewAndWorkflow.includes(key)), 'TASK_LOCKED', '待审核任务只允许调整审核人或推进方式')
      } else if (task.status === 'approved') {
        ensure(keys.every(key => taskWorkflowFields.includes(key)), 'TASK_LOCKED', '已通过任务只允许调整推进方式')
      } else if (activeStates.includes(task.status) && task.status !== 'not_started') {
        const allowed = ['dueAt', 'requireDeliveryMaterials', ...reviewAndWorkflow]
        ensure(keys.every(key => allowed.includes(key)), 'TASK_LOCKED', '已开始的任务只允许延期、调整交付材料、审核人或推进方式')
      } else {
        ensure(draft || task.status === 'not_started', 'TASK_LOCKED', '当前状态下任务计划已锁定')
      }

      const fields = taskWorkflowInput(changes)
      const workflow = taskWorkflow(project, { ...task, ...fields })
      checkTaskWorkflow(project, workflow)
      if ('requireDeliveryMaterials' in changes) fields.requireDeliveryMaterials = deliveryRequirement(changes.requireDeliveryMaterials)
      // The transaction has fenced project writes before this cross-document graph query.
      const graph = 'prerequisiteIds' in changes ? await graphOf(task.projectId)
        : await transactionPrerequisites(transaction, hasBlockingPrerequisites(task) ? task.prerequisiteIds : [])
      if ('title' in changes) fields.title = requiredText(changes.title, '任务名称', 200)
      if ('assigneeUid' in changes) {
        const text = draft ? draftText : requiredText
        fields.assigneeUid = text(changes.assigneeUid, '任务执行人', 128) || null
        if (fields.assigneeUid) await member(transaction, task.projectId, fields.assigneeUid)
      }
      if ('dueAt' in changes) {
        fields.dueAt = draft && changes.dueAt === null ? null : timestamp(changes.dueAt)
        if (!draft) {
          checkDeadline(fields.dueAt, project)
          ensure(task.status === 'not_started' || fields.dueAt >= task.dueAt,
            'INVALID_INPUT', '已开始的任务只允许延期')
        }
      }
      if ('plannedStartAt' in changes) fields.plannedStartAt = plannedStart(changes.plannedStartAt)
      if ('dueAt' in fields || 'plannedStartAt' in fields) {
        checkSchedule('plannedStartAt' in fields ? fields.plannedStartAt : task.plannedStartAt,
          'dueAt' in fields ? fields.dueAt : task.dueAt)
      }
      const reviewerUids = reviewerInput(changes)
      if (reviewerUids !== undefined) {
        fields.reviewerUids = reviewerUids
        const pending = reviewerUids.length && reviewStates.includes(task.status)
          ? await getDoc(transaction, 'task_submissions', task.currentSubmissionId) : null
        const submittedForReview = pending && pending.completionMode !== 'executor'
        const assignee = 'assigneeUid' in fields ? fields.assigneeUid : task.assigneeUid
        await checkReviewers(transaction, task.projectId, reviewerUids,
          workflow.reviewMode === 'manual' || submittedForReview ? assignee : null,
          submittedForReview ? pending.submittedBy : null)
      } else if (workflow.reviewMode === 'manual' && ('assigneeUid' in fields || fields.reviewMode === 'manual')) {
        const assignee = 'assigneeUid' in fields ? fields.assigneeUid : task.assigneeUid
        ensure(!configuredReviewerUids(task).includes(assignee), 'INVALID_INPUT', '请同时调整审核人，任务执行人须回避审核')
      }
      const text = draft ? draftText : requiredText
      for (const field of ['deliverable', 'acceptanceCriteria']) {
        if (field in changes) fields[field] = text(changes[field], field, 4000)
      }
      if ('prerequisiteIds' in changes) {
        fields.prerequisiteIds = dependencies(idList(changes.prerequisiteIds, '前置任务'), graph, task._id)
        checkPrerequisites(fields.prerequisiteIds, graph, task.projectId, draft)
      }
      const updated = await patchTask(transaction, task, fields)
      if (draft) return taskView(project, updated, graph)
      await notifyReassignment(transaction, task, updated.assigneeUid, project.revision)
      if (updated.dueAt !== task.dueAt) {
        await notify(transaction, updated, updated.assigneeUid, 'deadline_changed', project.revision)
      }
      if (JSON.stringify(updated.prerequisiteIds) !== JSON.stringify(task.prerequisiteIds)) {
        await notify(transaction, updated, updated.assigneeUid, 'dependencies_changed', project.revision)
        if (workflow.startMode !== 'automatic' && waitingOn(task, graph).length > 0 && waitingOn(updated, graph).length === 0) {
          await notify(transaction, updated, updated.assigneeUid, 'task_unlocked', project.revision)
        }
      }
      return taskView(project, await startAutomatically(transaction, project, updated, graph), graph)
    })
  },

  async previewReviewChange(uid, input) {
    const change = reviewChangeInput(input)
    const task = await readTask(db, requiredText(input.taskId, '任务 ID', 128))
    const project = await getDoc(db, 'projects', task.projectId)
    ensure(project, 'NOT_FOUND', '项目不存在')
    const actor = await member(db, task.projectId, uid, managers)
    const graph = await graphOf(task.projectId)
    const current = graph.get(task._id)
    ensure(current, 'NOT_FOUND', '任务不存在')
    const plan = reviewChangePlan(project, project.revision, current, graph, actor, change)
    ensure((await getDoc(db, 'projects', task.projectId))?.revision === project.revision,
      'RECHECK_PREVIEW_STALE', '项目内容已变化，请重新预览')
    return plan
  },

  async confirmReviewChange(uid, input) {
    const change = reviewChangeInput(input)
    const reason = requiredText(input.reason, '变更原因', 4000)
    const confirmation = requiredText(input.confirmation, '变更确认标识', 128)
    return taskWrite(uid, input, async (transaction, project, task, actor) => {
      requireManager(actor)
      ensure(input.revision === project.revision - 1, 'RECHECK_PREVIEW_STALE', '项目内容已变化，请重新预览')
      const graph = await graphOf(task.projectId)
      graph.set(task._id, task)
      const plan = reviewChangePlan(project, input.revision, task, graph, actor, change)
      ensure(plan.confirmation === confirmation, 'RECHECK_PREVIEW_STALE', '变更内容已变化，请重新预览')
      ensure(plan.canConfirm, 'OWNER_CONFIRMATION_REQUIRED', '此变更须由当前组长确认')
      const now = Date.now()
      const revoke = change.action === 'revoke_acceptance'
      const event = { action: change.action, by: uid, at: now, reason, sourceTaskId: task._id }
      for (const impact of plan.impacts) {
        const row = graph.get(impact.taskId)
        const isSource = row._id === task._id
        if (!isSource && impact.toStatus !== 'recheck') continue
        const patch = isSource ? Object.fromEntries(plan.details.map(({ field, to }) => [field, to])) : {}
        const submission = await getDoc(transaction, 'task_submissions', row.currentSubmissionId)
        const valid = row.status === 'approved'
          ? submission?.taskId === row._id && submission.reviewStatus === 'approved'
          : acceptsReview(row, submission)
        ensure(valid, 'REVIEW_CONFLICT', '未找到对应的当前成果，请刷新')
        await transaction.collection('task_submissions').doc(submission._id).update({
          reviewHistory: [...(submission.reviewHistory ?? []), event]
        })
        if ((isSource && revoke) || impact.toStatus === 'recheck') {
          if (isSource && revoke) {
            Object.assign(patch, { status: 'changes_requested', pendingSince: null, recheck: null })
          } else {
            Object.assign(patch, { status: 'recheck', pendingSince: now, recheck: event })
          }
          await notify(transaction, row, row.assigneeUid,
            isSource && revoke ? 'acceptance_revoked' : 'submission_recheck', project.revision, submission._id)
        }
        await patchTask(transaction, row, patch)
      }
      return { recheckPolicy: plan.recheckPolicy, impacts: plan.impacts, revision: project.revision }
    })
  },

  async handoffTask(uid, input) {
    const assigneeUid = requiredText(input.assigneeUid, '接手成员 ID', 128)
    return taskWrite(uid, input, async (transaction, project, task, actor) => {
      ensure(actor.role === 'owner', 'FORBIDDEN', '只有组长可以交接任务')
      ensure(task.version === input.version, 'VERSION_CONFLICT', '任务已被更新，请刷新')
      ensure(activeStates.includes(task.status), 'TASK_LOCKED', '待审核的任务请先完成审核，已通过的任务保留原执行人')
      await member(transaction, task.projectId, assigneeUid)
      ensure(assigneeUid !== task.assigneeUid, 'INVALID_INPUT', '请选择另一位在组成员')
      ensure(taskWorkflow(project, task).reviewMode === 'executor' || !configuredReviewerUids(task).includes(assigneeUid),
        'INVALID_INPUT', '请先调整审核人，任务执行人须回避审核')
      const prerequisites = await transactionPrerequisites(transaction, task.prerequisiteIds)
      const updated = await patchTask(transaction, task, { assigneeUid })
      await notifyReassignment(transaction, task, assigneeUid, project.revision)
      return taskView(project, updated, prerequisites)
    })
  },

  async listProjectTasks(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const actor = await member(db, projectId, uid)
    const includeDrafts = input.includeDrafts === true
    if (includeDrafts) requireManager(actor)
    const { assigneeUid, status, overdue, offset = 0, limit = 50, revision } = input
    ensure(Number.isSafeInteger(offset) && offset >= 0 &&
      Number.isSafeInteger(limit) && limit >= 1 && limit <= 100, 'INVALID_INPUT', '分页参数不正确')
    const project = await getDoc(db, 'projects', projectId)
    requireActiveProject(project)
    const verifyRevision = current => ensure(current === project.revision,
      'TASK_LIST_CHANGED', '项目任务已更新，请重新读取列表')
    if (revision !== undefined) verifyRevision(revision)
    const now = Date.now()
    if (!status && overdue !== true) {
      const filter = { projectId, deletedAt: activeRecord(), ...(assigneeUid ? { assigneeUid } : {}) }
      if (!includeDrafts) filter.status = command.neq('draft')
      const result = await page('tasks', filter,
        { offset, limit }, [['dueAt', 'asc']])
      const prerequisites = await loadPrerequisites(result.items)
      verifyRevision((await getDoc(db, 'projects', projectId))?.revision)
      return { ...result, revision: project.revision, items: result.items.map(task => taskView(project, task, prerequisites, now)) }
    }
    const graph = await graphOf(projectId)
    const tasks = Array.from(graph.values())
      .filter(task => includeDrafts || task.status !== 'draft')
      .filter(task => !assigneeUid || task.assigneeUid === assigneeUid)
      .map(task => taskView(project, task, graph, now))
      .filter(task => (!status || status === task.status) && (overdue !== true || task.overdue))
      .sort((a, b) => a.dueAt - b.dueAt || a.taskId.localeCompare(b.taskId))
    verifyRevision((await getDoc(db, 'projects', projectId))?.revision)
    return {
      items: tasks.slice(offset, offset + limit),
      nextOffset: offset + limit < tasks.length ? offset + limit : null,
      revision: project.revision
    }
  },

  async listMyTasks(uid, input) {
    const { view = 'todo', date, projectId } = input
    ensure(['todo', 'today', 'overdue', 'pending_review'].includes(view), 'INVALID_INPUT', '工作台筛选无效')
    const now = Date.now()
    const filter = {
      assigneeUid: uid,
      deletedAt: activeRecord(),
      status: command.in(view === 'pending_review' ? reviewStates : activeStates)
    }
    if (projectId !== undefined) {
      filter.projectId = requiredText(projectId, '项目 ID', 128)
      await member(db, filter.projectId, uid)
    }
    const start = date === undefined ? (view === 'today' ? dayStart(now) : null) : dateStart(date)
    const today = dayStart(now)
    if (start !== null) {
      const lower = view === 'today' ? Math.max(start, today) : start
      const upper = view === 'today' ? Math.min(start + day, today + day)
        : Math.min(start + day, view === 'overdue' ? now : Infinity)
      filter.dueAt = command.gte(lower).and(command.lt(upper))
    } else if (view === 'overdue') {
      filter.dueAt = command.lt(now)
    }
    const result = await page('tasks', filter, input, [['dueAt', 'asc']])
    const projectIds = [...new Set(result.items.map(task => task.projectId))]
    const projects = new Map(await Promise.all(projectIds.map(async id => {
      const [project, relationship] = await Promise.all([
        getDoc(db, 'projects', id), getDoc(db, 'project_members', identifier(id, uid))
      ])
      return [id, project && !project.deletedAt && isActiveMember(relationship) ? project : null]
    })))
    const visible = result.items.filter(task => projects.get(task.projectId))
    const prerequisites = await loadPrerequisites(visible)
    return {
      ...result,
      items: visible.map(task => ({
        ...taskView(projects.get(task.projectId), task, prerequisites, now),
        projectName: projects.get(task.projectId).name
      }))
    }
  },

  async getTask(uid, input) {
    const task = await readTask(db, requiredText(input.taskId, '任务 ID', 128))
    const actor = await member(db, task.projectId, uid)
    if (task.status === 'draft') requireManager(actor)
    const project = await getDoc(db, 'projects', task.projectId)
    requireActiveProject(project)
    const view = taskView(project, task, await loadPrerequisites([task]))
    if (!reviewStates.includes(task.status)) return view
    const submission = await getDoc(db, 'task_submissions', task.currentSubmissionId)
    if (task.status === 'recheck' && submission?.completionMode === 'executor') {
      return { ...view, canReview: false, canConfirmRecheck: task.assigneeUid === uid && !view.blockingTaskIds.length }
    }
    if (!managers.includes(actor.role)) return view
    const reviewerUids = await effectiveReviewerUids(db, task, submission?.submittedBy)
    return { ...view, ...reviewAvailability(uid, task, submission, reviewerUids, view.blockingTaskIds) }
  },

  async startTask(uid, input) {
    return taskWrite(uid, input, async (transaction, project, task) => {
      requireAssignee(task, uid)
      ensure(task.status === 'not_started', 'TASK_LOCKED', '当前状态无法开始任务')
      ensure(taskWorkflow(project, task).startMode === 'manual', 'AUTO_START_ENABLED', '此任务满足条件后由系统自动开工')
      const prerequisites = await requirePrerequisites(transaction, task)
      const now = Date.now()
      ensure(!(task.plannedStartAt > now), 'START_TIME_PENDING', '尚未到计划开始时间', { plannedStartAt: task.plannedStartAt })
      const updated = await patchTask(transaction, task, { status: 'in_progress', startedAt: now })
      return taskView(project, updated, prerequisites)
    })
  },

  async updateTaskProgress(uid, input) {
    const progressNote = requiredText(input.progressNote, '进展说明', 4000)
    return taskWrite(uid, input, async (transaction, project, task) => {
      requireAssignee(task, uid)
      ensure(['in_progress', 'changes_requested'].includes(task.status), 'TASK_LOCKED', '当前状态无法更新进展')
      const updated = await patchTask(transaction, task, { progressNote, progressUpdatedAt: Date.now() })
      return taskView(project, updated, await transactionPrerequisites(transaction, task.prerequisiteIds))
    })
  },

  async submitTask(uid, input) {
    const requestId = requiredText(input.requestId, '请求标识', 128)
    const summary = requiredText(input.summary, '成果说明', 4000)
    const uploadIds = input.uploadIds === undefined ? [] : idList(input.uploadIds, '成果附件').sort()
    const url = input.url === undefined || (typeof input.url === 'string' && !input.url.trim()) ? ''
      : requiredText(input.url, '成果链接', 2048)
    if (url) {
      let parsed
      try { parsed = new URL(url) } catch (_) {}
      ensure(parsed && ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password,
        'INVALID_INPUT', '成果链接需为 HTTP 或 HTTPS 地址')
    }
    return taskWrite(uid, input, async (transaction, project, task) => {
      requireAssignee(task, uid)
      const _id = identifier(task._id, requestId)
      const existing = await getDoc(transaction, 'task_submissions', _id)
      if (existing) {
        const previousIds = (existing.attachments ?? []).map(item => item.attachmentId).sort()
        ensure(existing.submittedBy === uid && existing.summary === summary && existing.url === url &&
          JSON.stringify(previousIds) === JSON.stringify(uploadIds),
          'REQUEST_CONFLICT', '请求标识已用于其他成果内容')
        return submissionView(existing)
      }
      await requireSubmissionReady(transaction, task, uid)
      ensure(task.requireDeliveryMaterials === false || url || uploadIds.length,
        'DELIVERY_MATERIALS_REQUIRED', '请添加至少一个文件或链接')
      if (uploadIds.length) requireAttachmentCount(uploadIds.length)
      const submittedAt = Date.now()
      const attachments = await consumeUploads(transaction, task, uid, uploadIds, _id, submittedAt)
      const completionMode = taskWorkflow(project, task).reviewMode
      const confirmed = completionMode === 'executor'
      const submission = {
        _id, requestId, taskId: task._id, versionNo: task.submissionCount + 1, submittedBy: uid,
        submittedAt, dueAtAtSubmission: task.dueAt, summary, url, attachments, completionMode,
        reviewStatus: confirmed ? 'approved' : 'pending',
        statusBeforeSubmission: task.status
      }
      if (confirmed) Object.assign(submission, { confirmedBy: uid, confirmedAt: submittedAt })
      await transaction.collection('task_submissions').add(submission)
      const updated = await patchTask(transaction, task, {
        status: confirmed ? 'approved' : 'pending_review', currentSubmissionId: _id,
        submissionCount: submission.versionNo, pendingSince: confirmed ? null : submittedAt, recheck: null
      })
      if (confirmed) await advanceSuccessors(transaction, project, updated)
      return submissionView(submission)
    })
  },

  async withdrawSubmission(uid, input) {
    const submissionId = requiredText(input.submissionId, '成果版本 ID', 128)
    return taskWrite(uid, input, async (transaction, project, task) => {
      const submission = await getDoc(transaction, 'task_submissions', submissionId)
      ensure(submission?.taskId === task._id, 'REVIEW_CONFLICT', '成果版本与任务不匹配，请刷新')
      ensure(submission.submittedBy === uid, 'FORBIDDEN', '只有提交人可以撤回此版本')
      const result = row => ({ taskId: task._id, submission: submissionView(row) })
      if (submission.reviewStatus === 'withdrawn') return result(submission)
      ensure(reviewStates.includes(task.status) && task.currentSubmissionId === submissionId &&
        (task.status !== 'recheck' || task.version === input.version) &&
        submission.reviewStatus === 'pending', 'REVIEW_CONFLICT', '成果版本或审核状态已变化，请刷新')
      const withdrawal = { reviewStatus: 'withdrawn', withdrawnAt: Date.now() }
      await transaction.collection('task_submissions').doc(submissionId).update(withdrawal)
      await patchTask(transaction, task, {
        status: statusAfterWithdrawal(submission), currentSubmissionId: null, pendingSince: null, recheck: null
      })
      return result({ ...submission, ...withdrawal })
    })
  },

  async reviewSubmission(uid, input) {
    const submissionId = requiredText(input.submissionId, '成果版本 ID', 128)
    const { decision } = input
    ensure(['approve', 'return'].includes(decision), 'INVALID_INPUT', '审核决定不正确')
    const reviewComment = decision === 'return' || input.comment
      ? requiredText(input.comment, '审核意见', 4000) : ''
    return taskWrite(uid, input, async (transaction, project, task, actor) => {
      requireManager(actor)
      ensure(reviewStates.includes(task.status) && task.currentSubmissionId === submissionId &&
        (task.status !== 'recheck' || task.version === input.version),
        'REVIEW_CONFLICT', '成果版本或审核状态已变化，请刷新')
      const submission = await getDoc(transaction, 'task_submissions', submissionId)
      ensure(acceptsReview(task, submission), 'REVIEW_CONFLICT', '该成果版本已不能审核')
      ensure(submission.submittedBy !== uid, 'FORBIDDEN', '不能审核本人提交的成果')
      await requirePrerequisites(transaction, task)
      const reviewerUids = await effectiveReviewerUids(transaction, task, submission.submittedBy)
      ensure(!reviewerUids.length || reviewerUids.includes(uid), 'FORBIDDEN', '当前成果由指定审核人审核', {
        reviewerUids,
        reviewerUid: reviewerUids.length === 1 ? reviewerUids[0] : null
      })
      const review = {
        reviewStatus: decision === 'approve' ? 'approved' : 'returned',
        reviewedBy: uid, reviewedAt: Date.now(), reviewComment
      }
      if (task.status === 'recheck') {
        const history = submission.reviewHistory ?? []
        const original = history.some(item => item.action === 'original_review') || !submission.reviewedBy ? [] : [{
          action: 'original_review', by: submission.reviewedBy, at: submission.reviewedAt,
          decision: submission.reviewStatus, comment: submission.reviewComment ?? ''
        }]
        review.reviewHistory = [...original, ...history, {
          action: 'recheck', by: uid, at: review.reviewedAt, decision: review.reviewStatus, comment: reviewComment
        }]
      }
      await transaction.collection('task_submissions').doc(submissionId).update(review)
      const updated = await patchTask(transaction, task, {
        status: decision === 'approve' ? 'approved' : 'changes_requested', recheck: null, pendingSince: null
      })
      await notify(transaction, task, submission.submittedBy,
        decision === 'approve' ? 'submission_approved' : 'submission_returned', project.revision, submissionId)
      if (decision === 'approve') await advanceSuccessors(transaction, project, updated)
      return { taskId: task._id, status: updated.status, submission: submissionView({ ...submission, ...review }) }
    })
  },

  async confirmTaskRecheck(uid, input) {
    return taskWrite(uid, input, async (transaction, project, task) => {
      requireAssignee(task, uid)
      const submissionId = requiredText(input.submissionId, '成果版本 ID', 128)
      ensure(task.status === 'recheck' && task.version === input.version && task.currentSubmissionId === submissionId,
        'REVIEW_CONFLICT', '成果版本或复核状态已变化，请刷新')
      const submission = await getDoc(transaction, 'task_submissions', submissionId)
      ensure(submission?.taskId === task._id && submission.completionMode === 'executor',
        'REVIEW_CONFLICT', '此版本需要人工审核')
      await requirePrerequisites(transaction, task)
      const reviewHistory = [...(submission.reviewHistory ?? []),
        { action: 'executor_recheck', by: uid, at: Date.now(), decision: 'approved' }]
      await transaction.collection('task_submissions').doc(submissionId).update({ reviewHistory })
      const updated = await patchTask(transaction, task, { status: 'approved', recheck: null, pendingSince: null })
      await advanceSuccessors(transaction, project, updated)
      return { taskId: task._id, status: updated.status, submission: submissionView({ ...submission, reviewHistory }) }
    })
  },

  async listSubmissions(uid, input) {
    const task = await readTask(db, requiredText(input.taskId, '任务 ID', 128))
    const actor = await member(db, task.projectId, uid)
    if (task.status === 'draft') requireManager(actor)
    const result = await page('task_submissions', { taskId: task._id }, input, [['versionNo', 'desc']])
    return { ...result, items: result.items.map(submissionView) }
  },

  async listPendingReviews(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    await member(db, projectId, uid, managers)
    const project = await getDoc(db, 'projects', projectId)
    requireActiveProject(project)
    const result = await page('tasks', { projectId, deletedAt: activeRecord(), status: command.in(reviewStates) }, input,
      [['pendingSince', 'asc']])
    const graph = await loadPrerequisites(result.items)
    const membershipCache = new Map()
    const items = await Promise.all(result.items.map(async task => {
      const submission = await getDoc(db, 'task_submissions', task.currentSubmissionId)
      if (!acceptsReview(task, submission)) return null
      const reviewerUids = await effectiveReviewerUids(db, task, submission.submittedBy, membershipCache)
      const view = taskView(project, task, graph)
      return { ...view, ...reviewAvailability(uid, task, submission, reviewerUids, view.blockingTaskIds), submission: submissionView(submission) }
    }))
    return { ...result, items: items.filter(Boolean) }
  },

  async getProjectProgress(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    await member(db, projectId, uid)
    const project = await getDoc(db, 'projects', projectId)
    requireActiveProject(project)
    const graph = await graphOf(projectId)
    const now = Date.now()
    const counts = {}
    const members = {}
    let overdue = 0
    for (const task of graph.values()) {
      if (task.status === 'draft') continue
      const view = taskView(project, task, graph, now)
      counts[view.status] = (counts[view.status] || 0) + 1
      const person = members[task.assigneeUid] || { uid: task.assigneeUid, counts: {}, overdue: 0 }
      person.counts[view.status] = (person.counts[view.status] || 0) + 1
      if (view.overdue) {
        person.overdue++
        overdue++
      }
      members[task.assigneeUid] = person
    }
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0)
    const approved = counts.approved || 0
    return { projectId, total, approved, completed: isProjectCompleted(graph.size, approved), counts, overdue, byAssignee: Object.values(members) }
  }
}
