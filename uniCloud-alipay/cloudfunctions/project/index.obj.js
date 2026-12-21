const uniIdCommon = require('uni-id-common')
const projects = require('./projects')
const { runTaskAutomation, ...tasks } = require('./tasks')
const { methods: deletionMethods, processDeletionJobs } = require('./deletion-jobs')
const { cleanupAttachments } = require('./attachments')
const { BusinessError, activeMemberStatus, activeRecord, command, db, ensure, getDoc, member, page, requiredText } = require('./db')

function notificationView({ _id, eventKey, recipientUid, clearedAt, ...message }) {
  return { ...message, notificationId: _id, readAt: message.readAt ?? null }
}

async function notificationReferences(collection, ids, fields) {
  if (!ids.length) return new Map()
  const keys = [...new Set(ids)]
  const { data } = await db.collection(collection).where({ _id: command.in(keys) })
    .field({ _id: true, deletedAt: true, ...fields }).limit(keys.length).get()
  return new Map(data.map(row => [row._id, row]))
}

function hiddenTask(task) {
  return task?.deletedAt || task?.status === 'draft'
}

const notifications = {
  async listMyNotifications(uid, input) {
    const filter = { recipientUid: uid, clearedAt: command.exists(false) }
    if (input.projectId !== undefined) {
      filter.projectId = requiredText(input.projectId, '项目 ID', 128)
      await member(db, filter.projectId, uid)
    }
    const result = await page('notifications', filter, input, [['createdAt', 'desc']])
    if (!result.items.length) return result
    const projectIds = [...new Set(result.items.map(row => row.projectId))]
    const { data: memberships } = await db.collection('project_members')
      .where({ uid, projectId: command.in(projectIds), status: activeMemberStatus() })
      .field({ projectId: true }).limit(projectIds.length).get()
    const visibleProjects = new Set(memberships.map(row => row.projectId))
    const candidates = result.items.filter(row => visibleProjects.has(row.projectId))
    const [projects, tasks] = await Promise.all([
      notificationReferences('projects', candidates.map(row => row.projectId), { name: true }),
      notificationReferences('tasks', candidates.map(row => row.taskId), { title: true, status: true })
    ])
    const visible = candidates.filter(row => !projects.get(row.projectId)?.deletedAt && !hiddenTask(tasks.get(row.taskId)))
    return {
      ...result,
      items: visible.map(row => ({
        ...notificationView(row),
        projectName: projects.get(row.projectId)?.name ?? null,
        taskTitle: tasks.get(row.taskId)?.title ?? null
      }))
    }
  },

  async markRead(uid, input) {
    const notificationId = requiredText(input.notificationId, '消息 ID', 128)
    const message = await getDoc(db, 'notifications', notificationId)
    ensure(message && message.recipientUid === uid && !message.clearedAt, 'NOT_FOUND', '消息不存在')
    await member(db, message.projectId, uid)
    if (message.taskId) {
      ensure(!hiddenTask(await getDoc(db, 'tasks', message.taskId)), 'NOT_FOUND', '消息关联的任务已不可见')
    }
    if (message.readAt != null) return notificationView(message)
    const readAt = Date.now()
    const result = await db.collection('notifications').where({
      _id: notificationId, recipientUid: uid, readAt: activeRecord(), clearedAt: command.exists(false)
    }).update({ readAt })
    const updated = result.updated ? { ...message, readAt } : await getDoc(db, 'notifications', notificationId)
    ensure(updated && !updated.clearedAt, 'NOT_FOUND', '消息不存在')
    return notificationView(updated)
  },

  async clearReadNotifications(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    await member(db, projectId, uid)
    const result = await db.collection('notifications').where({
      recipientUid: uid, projectId, readAt: command.gt(0), clearedAt: command.exists(false)
    }).update({ clearedAt: Date.now() })
    return { clearedCount: result.updated }
  }
}

function authenticated(method) {
  return async function (input = {}) {
    let session = {}
    try {
      const token = this.getUniIdToken()
      ensure(token, 'AUTH_REQUIRED', '请先登录')
      const auth = uniIdCommon.createInstance({ clientInfo: this.getClientInfo() })
      const result = await auth.checkToken(token)
      if (result.errCode) {
        return { errCode: result.errCode, errMsg: result.errMsg || '请重新登录' }
      }
      ensure(result.uid, 'AUTH_REQUIRED', '请先登录')
      if (result.token && result.tokenExpired) {
        session = { newToken: { token: result.token, tokenExpired: result.tokenExpired } }
      }
      ensure(input && typeof input === 'object' && !Array.isArray(input), 'INVALID_INPUT', '参数需为对象')
      return { errCode: 0, data: await method(result.uid, input), ...session }
    } catch (error) {
      if (error instanceof BusinessError) {
        return { errCode: error.code, errMsg: error.message, data: error.data, ...session }
      }
      console.error('YanXu project request failed', error.errCode || error.code || error.name)
      return { errCode: 'SERVER_ERROR', errMsg: '暂时无法处理请求，请稍后重试', ...session }
    }
  }
}

module.exports = Object.fromEntries(
  Object.entries({ ...projects, ...tasks, ...notifications, ...deletionMethods })
    .map(([name, method]) => [name, authenticated(method)])
)
module.exports._timing = async () => {
  const results = await Promise.allSettled([runTaskAutomation(), processDeletionJobs(), cleanupAttachments()])
  for (const result of results) if (result.status === 'rejected') throw result.reason
  return results.map(result => result.value)
}
