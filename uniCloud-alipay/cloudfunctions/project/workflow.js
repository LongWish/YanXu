const { activeRecord, all, db, ensure, getDoc } = require('./db')

const preferenceCollection = 'workflow_preferences'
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
  ensure(['manual', 'automatic'].includes(candidate.startMode) && ['manual', 'executor'].includes(candidate.reviewMode) &&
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

function canStartAutomatically(task, graph, now) {
  return task.status === 'not_started' && !task.deletedAt && !(task.plannedStartAt > now) &&
    task.prerequisiteIds.every(id => {
      const row = graph.get(id)
      return row?.projectId === task.projectId && !row.deletedAt && row.status === 'approved'
    })
}

async function eligibleStarts(projectId, now) {
  const tasks = await all('tasks', { projectId, deletedAt: activeRecord() })
  const graph = new Map(tasks.map(task => [task._id, task]))
  return tasks.filter(task => canStartAutomatically(task, graph, now))
}

module.exports = { canStartAutomatically, eligibleStarts, preferenceCollection, userWorkflow, workflowInput, workflowOf }
