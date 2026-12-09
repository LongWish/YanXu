const uniIdCommon = require('uni-id-common')
const projects = require('./projects')
const tasks = require('./tasks')
const { BusinessError, command, db, ensure, getDoc, page, requiredText } = require('./db')

function notificationView({ _id, eventKey, recipientUid, ...message }) {
  return { ...message, notificationId: _id, readAt: message.readAt ?? null }
}

const notifications = {
  async listMyNotifications(uid, input) {
    const result = await page('notifications', { recipientUid: uid }, input, [['createdAt', 'desc']])
    return { ...result, items: result.items.map(notificationView) }
  },

  async markRead(uid, input) {
    const notificationId = requiredText(input.notificationId, '消息 ID', 128)
    const message = await getDoc(db, 'notifications', notificationId)
    ensure(message && message.recipientUid === uid, 'NOT_FOUND', '消息不存在')
    if (message.readAt !== undefined) return notificationView(message)
    const readAt = Date.now()
    const result = await db.collection('notifications').where({
      _id: notificationId, recipientUid: uid, readAt: command.exists(false)
    }).update({ readAt })
    const updated = result.updated ? { ...message, readAt } : await getDoc(db, 'notifications', notificationId)
    return notificationView(updated)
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
  Object.entries({ ...projects, ...tasks, ...notifications })
    .map(([name, method]) => [name, authenticated(method)])
)
