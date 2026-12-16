export function taskLayers(tasks) {
  const byId = new Map(tasks.map(task => [task.taskId, task]))
  const pending = new Map(tasks.map(task => [task.taskId, new Set(
    (task.prerequisiteIds || []).filter(id => byId.has(id))
  )]))
  const layers = []
  while (pending.size) {
    const ready = [...pending].filter(([, parents]) => !parents.size).map(([id]) => id)
    if (!ready.length) return { layers, unresolved: [...pending.keys()] }
    layers.push(ready)
    for (const id of ready) pending.delete(id)
    for (const parents of pending.values()) {
      for (const id of ready) parents.delete(id)
    }
  }
  return { layers, unresolved: [] }
}

export function formatDependencyError(error, names) {
  const cycle = error.data?.cycle
  return error.code === 'DEPENDENCY_CYCLE' && Array.isArray(cycle) && cycle.length
    ? '任务依赖形成循环：' + cycle.map(id => names[id] || id).join(' → ')
    : error.message
}

export function withPrerequisites(tasks, taskId, prerequisiteIds) {
  return tasks.map(task => task.taskId === taskId ? { ...task, prerequisiteIds } : task)
}
