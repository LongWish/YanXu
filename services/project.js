import { presentExamples } from './example-projects.mjs'

let project

export async function callProject(method, input = {}) {
  try {
    project ||= uniCloud.importObject('project', { customUI: true })
    const response = await project[method](input)
    if (response.errCode !== 0) throw response
    return response.data
  } catch (error) {
    const code = String(error.errCode || '')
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
      return presentExamples(method, input, items)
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

// 工作流预设（对齐后端 workflow.preset）
export const workflowPresets = [
  { id: 'strict', startMode: 'manual', reviewMode: 'manual', notificationMode: 'standard', title: '严格协作', desc: '手动开工 · 人工审核 · 站内提醒' },
  { id: 'automatic', startMode: 'automatic', reviewMode: 'executor', notificationMode: 'standard', title: '自动推进', desc: '自动开工 · 执行人确认 · 站内提醒' },
  { id: 'personal', startMode: 'automatic', reviewMode: 'executor', notificationMode: 'off', title: '个人规划', desc: '自动开工 · 执行人确认 · 关闭提醒' }
]

export function workflowSettings(workflow) {
  const preset = workflowPresets.find(item => item.id === workflow?.preset) || workflowPresets[0]
  return {
    preset: preset.id,
    startMode: workflow?.startMode ?? preset.startMode,
    reviewMode: preset.id === 'personal' ? 'executor' : (workflow?.reviewMode ?? preset.reviewMode),
    notificationMode: workflow?.notificationMode ?? preset.notificationMode
  }
}

// 站内消息类型（含后端新增 task_auto_started 等）
export const notificationLabels = {
  task_assigned: '有新任务分配给你',
  task_reassigned: '任务负责人已变更',
  deadline_changed: '任务截止时间已变更',
  dependencies_changed: '任务依赖已变更',
  task_unlocked: '前置任务已通过，可以开始',
  task_auto_started: '任务已自动开工',
  submission_approved: '成果审核通过',
  submission_returned: '成果退回修改',
  acceptance_revoked: '任务验收被撤回',
  submission_recheck: '成果进入复核'
}

export const customProjectMode = { id: 'custom', title: '自定义', desc: '单独设置开工、审核与站内提醒' }

export function workflowMode(workflow) {
  const settings = workflowSettings(workflow)
  return workflowPresets.find(preset => (preset.id === 'personal') === (settings.preset === 'personal') &&
    ['startMode', 'reviewMode', 'notificationMode'].every(key => preset[key] === settings[key])) ?? customProjectMode
}

export function workflowSummary(workflow) {
  const { startMode, reviewMode, notificationMode } = workflowSettings(workflow)
  return [
    startMode === 'automatic' ? '自动开工' : '手动开工',
    reviewMode === 'executor' ? '执行人确认完成' : '人工审核',
    notificationMode === 'off' ? '关闭提醒' : '站内提醒'
  ]
}

// uni-id 的 avatar_file 是云端文件对象，avatar 可能是普通字符串；这里统一取可展示的 URL。
export function avatarUrl(avatar) {
  if (!avatar) return ''
  if (typeof avatar === 'string') return avatar
  if (typeof avatar === 'object') return avatar.url || avatar.fileID || ''
  return ''
}

// 把 listMembers 的结果整理成 uid → 成员 / 昵称 / 头像 的目录，供各页面展示头像与署名。
export function memberDirectory(members = []) {
  const byUid = {}
  const names = {}
  const avatars = {}
  for (const member of members) {
    const uid = member.uid
    if (!uid) continue
    byUid[uid] = member
    names[uid] = member.nickname || '组员'
    avatars[uid] = avatarUrl(member.avatar)
  }
  return { byUid, names, avatars }
}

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
