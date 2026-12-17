const loginPage = '/uni_modules/uni-id-pages/pages/login/login-withpwd'
let project
let goingToLogin = false

export async function callProject(method, input = {}) {
  try {
    project ||= uniCloud.importObject('project', { customUI: true })
    const response = await project[method](input)
    if (response.errCode !== 0) throw response
    return response.data
  } catch (error) {
    const code = String(error.errCode || '')
    const needsLogin = code.startsWith('TOKEN_INVALID') ||
      ['AUTH_REQUIRED', 'uni-id-token-expired', 'uni-id-check-token-failed'].includes(code)
    if (needsLogin && !goingToLogin) {
      goingToLogin = true
      uni.reLaunch({ url: loginPage, complete: () => { goingToLogin = false } })
    }
    const message = error.errMsg || error.message || '请求失败，请重试'
    throw Object.assign(new Error(message), { code, data: error.data || error.result?.data })
  }
}

export async function listAll(method, input = {}) {
  for (let attempt = 1; ; attempt++) {
    const items = []
    let offset = 0
    let revision
    try {
      do {
        const query = { ...input, offset, limit: 50 }
        if (revision !== undefined) query.revision = revision
        const page = await callProject(method, query)
        revision = page.revision
        items.push(...page.items)
        offset = page.nextOffset
      } while (offset !== null)
      return items
    } catch (error) {
      if (method !== 'listProjectTasks' || error.code !== 'TASK_LIST_CHANGED' || attempt >= 3) throw error
    }
  }
}

export const statusLabels = {
  draft: '草稿', scheduled: '尚未到开始时间', ready: '可开始', waiting: '等待前置', in_progress: '进行中',
  changes_requested: '待修改', pending_review: '待审核', recheck: '待复核', approved: '已通过'
}

export const roleLabels = { owner: '组长', admin: '管理员', member: '成员' }

export function dateParts(timestamp = Date.now()) {
  const [date, time] = new Date(timestamp + 8 * 3600000).toISOString().split('T')
  return { date, time: time.slice(0, 5) }
}

export function formatTime(timestamp) {
  if (!Number.isFinite(timestamp)) return '—'
  const { date, time } = dateParts(timestamp)
  return date + ' ' + time
}

export function deadline({ date, time }) {
  const value = Date.parse(date + 'T' + time + ':00+08:00')
  if (!Number.isFinite(value)) throw new Error('请选择截止日期和时间')
  return value
}

export const requestId = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
export const taskUrl = (taskId, submissionId) => '/pages/task/detail?taskId=' + encodeURIComponent(taskId)
  + (submissionId ? '&submissionId=' + encodeURIComponent(submissionId) : '')
