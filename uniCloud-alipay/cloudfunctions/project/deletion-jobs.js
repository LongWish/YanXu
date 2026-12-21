const { command, db, ensure, getDoc, identifier, inTransaction, member, page,
  projectWrite, requiredText, restoreWindow } = require('./db')
const { nativeAttachmentStorage } = require('./attachment-storage')

const collection = 'deletion_jobs'
const retryDelay = 5 * 60 * 1000

function jobView(job) {
  const { _id, scope, targetId, status, requestedAt, completedAt, lastError } = job
  return { jobId: _id, scope, targetId, status, requestedAt, completedAt: completedAt ?? null, lastError: lastError ?? null }
}

async function requestPurge(uid, input, scope) {
  const projectScope = scope === 'project'
  const targetId = requiredText(projectScope ? input.projectId : input.taskId, projectScope ? '项目 ID' : '任务 ID', 128)
  const version = projectScope ? input.revision : input.version
  ensure(Number.isSafeInteger(version) && version >= 0, 'INVALID_INPUT', '回收站版本无效')
  const jobId = identifier('permanent-deletion', scope, targetId, version)
  const cached = await getDoc(db, collection, jobId)
  if (cached) {
    ensure(cached.requestedBy === uid, 'FORBIDDEN', '无权查看此清理任务')
    return jobView(cached)
  }
  const initial = projectScope ? null : await getDoc(db, 'tasks', targetId)
  ensure(projectScope || initial, 'NOT_FOUND', '任务不存在')
  const projectId = projectScope ? targetId : initial.projectId
  return projectWrite(projectId, async (transaction, project) => {
    await member(transaction, projectId, uid, ['owner'])
    const existing = await getDoc(transaction, collection, jobId)
    if (existing) {
      ensure(existing.requestedBy === uid, 'FORBIDDEN', '无权查看此清理任务')
      return jobView(existing)
    }
    const target = projectScope ? project : await getDoc(transaction, 'tasks', targetId)
    ensure(target?.deletedAt, 'PURGE_NOT_DELETED', '只有回收站中的项目或任务可以永久删除')
    ensure(!target.purgeJobId, 'PURGE_IN_PROGRESS', '此记录正在永久清理')
    ensure((projectScope ? project.revision - 1 : target.version) === version,
      'VERSION_CONFLICT', '回收站记录已更新，请刷新')
    const now = Date.now()
    ensure(now >= target.deletedAt + restoreWindow, 'PURGE_NOT_DUE', '需等 30 天恢复期结束',
      { eligibleAt: target.deletedAt + restoreWindow })
    if (projectScope) {
      const pending = await page(collection, { projectId, scope: 'task', status: 'pending' }, { limit: 1 })
      ensure(!pending.items.length, 'PURGE_TASK_PENDING', '项目中还有任务正在清理，请稍后重试')
    }
    const job = { _id: jobId, scope, targetId, projectId, requestedBy: uid, requestedAt: now,
      status: 'pending', nextAttemptAt: now }
    await transaction.collection(collection).add(job)
    await transaction.collection(projectScope ? 'projects' : 'tasks').doc(targetId).update({ purgeJobId: jobId })
    return jobView(job)
  }, { includeDeleted: projectScope })
}

const methods = {
  purgeProject: (uid, input) => requestPurge(uid, input, 'project'),
  purgeTask: (uid, input) => requestPurge(uid, input, 'task'),

  async getDeletionJob(uid, input) {
    const row = await getDoc(db, collection, requiredText(input.jobId, '清理任务 ID', 128))
    ensure(row?.requestedBy === uid, 'NOT_FOUND', '找不到此清理任务')
    return jobView(row)
  }
}

async function rowsOf(name, filter, limit) {
  return (await page(name, filter, { limit })).items
}

async function requireReusableTarget(scope, targetId) {
  const rows = await rowsOf(collection, { scope, targetId }, 1)
  ensure(!rows.length, 'RECORD_PURGED', '原记录已永久删除，请使用新的请求标识')
}

async function removeRows(name, filter) {
  const rows = await rowsOf(name, filter, 25)
  for (const row of rows) await db.collection(name).doc(row._id).remove()
  return rows.length
}

async function purgeAttachments(filter, job, storage) {
  const name = 'task_attachment_uploads'
  const rows = await rowsOf(name, filter, 4)
  for (const row of rows) {
    const current = await getDoc(db, name, row._id)
    if (!current) continue
    if (current.state !== 'cleaned') {
      await db.collection(name).doc(row._id).update({ state: 'cleaning', cleanupAt: null,
        encryptionKey: null, purgeJobId: job._id })
      await storage.reclaim(current.objectKey)
    }
    await db.collection(name).doc(row._id).remove()
  }
  return rows.length
}

async function unlinkTaskReferences(projectId, taskId) {
  const rows = await rowsOf('tasks', { projectId, referenceFromIds: taskId }, 25)
  for (const row of rows) {
    await inTransaction(async transaction => {
      const task = await getDoc(transaction, 'tasks', row._id)
      if (!task?.referenceFromIds?.includes(taskId)) return
      const referenceFromIds = task.referenceFromIds.filter(id => id !== taskId)
      await transaction.collection('tasks').doc(row._id).update({ referenceFromIds })
    })
  }
  return rows.length
}

async function purgeTaskRecords(job, taskId, storage) {
  if (await purgeAttachments({ projectId: job.projectId, taskId }, job, storage)) return false
  if (await removeRows('task_submissions', { taskId })) return false
  if (await removeRows('notifications', { projectId: job.projectId, taskId })) return false
  if (job.scope === 'task' && await unlinkTaskReferences(job.projectId, taskId)) return false
  if (await getDoc(db, 'tasks', taskId)) await db.collection('tasks').doc(taskId).remove()
  return true
}

async function advanceJob(job, storage) {
  const project = await getDoc(db, 'projects', job.projectId)
  const projectScope = job.scope === 'project'
  const target = projectScope ? project : await getDoc(db, 'tasks', job.targetId)
  if (target) {
    ensure(target.deletedAt && target.purgeJobId === job._id &&
      (projectScope || target.projectId === job.projectId), 'PURGE_TARGET_CHANGED', '回收站记录与清理任务不匹配')
  }
  if (!projectScope) return purgeTaskRecords(job, job.targetId, storage)
  const [task] = await rowsOf('tasks', { projectId: job.projectId }, 1)
  if (task) {
    await purgeTaskRecords(job, task._id, storage)
    return false
  }
  if (await purgeAttachments({ projectId: job.projectId }, job, storage)) return false
  if (await removeRows('notifications', { projectId: job.projectId })) return false
  if (await removeRows('project_members', { projectId: job.projectId })) return false
  if (await getDoc(db, 'project_invites', job.projectId)) await db.collection('project_invites').doc(job.projectId).remove()
  if (project) await db.collection('projects').doc(job.projectId).remove()
  return true
}

async function processDeletionJobs(storage = nativeAttachmentStorage(), now = Date.now()) {
  const result = await page(collection, { status: 'pending', nextAttemptAt: command.lte(now) }, { limit: 3 },
    [['nextAttemptAt', 'asc']])
  for (const row of result.items) {
    const job = await inTransaction(async transaction => {
      const current = await getDoc(transaction, collection, row._id)
      if (current?.status !== 'pending' || current.nextAttemptAt > now) return null
      await transaction.collection(collection).doc(row._id).update({ nextAttemptAt: now + retryDelay })
      return current
    })
    if (!job) continue
    const ref = db.collection(collection).doc(job._id)
    try {
      const deadline = Date.now() + 12000
      let completed = false
      for (let batch = 0; batch < 3 && !completed && Date.now() < deadline; batch++) {
        completed = await advanceJob(job, storage)
      }
      await ref.update(completed ? { status: 'completed', completedAt: Date.now(), lastError: null }
        : { nextAttemptAt: now, lastError: null })
    } catch (error) {
      console.error('YanXu permanent deletion retry', job._id, error.errCode || error.code || error.name)
      await ref.update({ lastError: '清理未完成，将自动重试' })
    }
  }
  return { checked: result.items.length }
}

module.exports = { methods, processDeletionJobs, requireReusableTarget }
