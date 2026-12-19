const { db, ensure, getDoc } = require('./db')

const preferenceCollection = 'workflow_preferences'
const taskWorkflowFields = ['startMode', 'reviewMode']
const startModes = ['manual', 'automatic']
const reviewModes = ['manual', 'executor']
const presets = {
  strict: { startMode: 'manual', reviewMode: 'manual', notificationMode: 'standard' },
  automatic: { startMode: 'automatic', reviewMode: 'executor', notificationMode: 'standard' },
  personal: { startMode: 'automatic', reviewMode: 'executor', notificationMode: 'off' }
}

function workflowInput(input) {
  ensure(input && typeof input === 'object' && !Array.isArray(input) &&
    Object.keys(input).every(key => ['preset', 'startMode', 'reviewMode', 'notificationMode'].includes(key)) &&
    Object.hasOwn(presets, input.preset), 'INVALID_INPUT', '工作流配置不正确')
  const candidate = { ...presets[input.preset], ...input }
  ensure(startModes.includes(candidate.startMode) && reviewModes.includes(candidate.reviewMode) &&
    ['standard', 'off'].includes(candidate.notificationMode), 'INVALID_INPUT', '工作流设置不正确')
  ensure(candidate.preset !== 'personal' || candidate.reviewMode === 'executor',
    'INVALID_INPUT', '个人项目的成果由执行人确认完成')
  return { preset: candidate.preset, startMode: candidate.startMode, reviewMode: candidate.reviewMode,
    notificationMode: candidate.notificationMode }
}

const defaultWorkflow = { preset: 'strict', ...presets.strict }
const workflowOf = project => project?.workflow ?? defaultWorkflow

async function userWorkflow(uid) {
  return (await getDoc(db, preferenceCollection, uid))?.workflow ?? defaultWorkflow
}

function taskModes({ startMode, reviewMode }) {
  return { startMode, reviewMode }
}

function taskWorkflow(project, task) {
  const legacy = project.legacyTaskWorkflow ?? workflowOf(project)
  return { startMode: task.startMode ?? legacy.startMode, reviewMode: task.reviewMode ?? legacy.reviewMode }
}

function taskWorkflowInput(input) {
  const fields = {}
  if (input.startMode !== undefined) {
    ensure(startModes.includes(input.startMode), 'INVALID_INPUT', '任务开工方式不正确')
    fields.startMode = input.startMode
  }
  if (input.reviewMode !== undefined) {
    ensure(reviewModes.includes(input.reviewMode), 'INVALID_INPUT', '任务审核方式不正确')
    fields.reviewMode = input.reviewMode
  }
  return fields
}

function checkTaskWorkflow(project, { reviewMode }) {
  ensure(workflowOf(project).preset !== 'personal' || reviewMode === 'executor',
    'INVALID_INPUT', '个人项目的成果由执行人确认完成')
}

function canStartAutomatically(project, task, graph, now) {
  return taskWorkflow(project, task).startMode === 'automatic' && task.status === 'not_started' && !task.deletedAt && !(task.plannedStartAt > now) &&
    task.prerequisiteIds.every(id => {
      const row = graph.get(id)
      return row?.projectId === task.projectId && !row.deletedAt && row.status === 'approved'
    })
}

module.exports = {
  canStartAutomatically, checkTaskWorkflow, preferenceCollection, taskModes, taskWorkflow, taskWorkflowFields,
  taskWorkflowInput, userWorkflow, workflowInput, workflowOf
}
