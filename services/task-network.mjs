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

export function orderTaskLayers(tasks, layers) {
  const parentsById = new Map(tasks.map(({ taskId, prerequisiteIds }) => [taskId, new Set(prerequisiteIds)]))
  const verticalPosition = new Map()

  return layers.map(layer => {
    const rows = layer.map((id, row) => {
      const parents = [...parentsById.get(id)].filter(parent => verticalPosition.has(parent))
      const center = row - (layer.length - 1) / 2
      const preferred = parents.length
        ? parents.reduce((total, parent) => total + verticalPosition.get(parent), 0) / parents.length
        : center
      return { id, row, preferred }
    })
    rows.sort((a, b) => a.preferred - b.preferred || a.row - b.row)
    return rows.map(({ id }, row) => {
      verticalPosition.set(id, row - (layer.length - 1) / 2)
      return id
    })
  })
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
