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
  const label = { DEPENDENCY_CYCLE: '任务依赖形成循环', GRAPH_CYCLE: '工作网络连线形成循环' }[error.code]
  return label && Array.isArray(cycle) && cycle.length
    ? label + '：' + cycle.map(id => names[id] || id).join(' → ')
    : error.message
}

export function withPrerequisites(tasks, taskId, prerequisiteIds) {
  return tasks.map(task => task.taskId === taskId ? { ...task, prerequisiteIds } : task)
}

export function acceptsDependencies(task) {
  return ['draft', 'ready', 'waiting', 'scheduled', 'pending_review', 'recheck', 'approved'].includes(task.status)
}

function connectionCycle(byId, from, to, includeReferences = false) {
  const nextInCycle = new Map([[from, null]])
  const pending = [from]
  for (const id of pending) {
    if (id === to) {
      const chain = [to]
      for (let next = nextInCycle.get(to); next !== null; next = nextInCycle.get(next)) chain.push(next)
      chain.push(to)
      return chain
    }
    const task = byId.get(id)
    const sources = task?.prerequisiteIds ?? []
    const references = includeReferences ? task?.referenceFromIds ?? [] : []
    for (const parent of [...sources, ...references]) {
      if (!byId.has(parent) || nextInCycle.has(parent)) continue
      nextInCycle.set(parent, id)
      pending.push(parent)
    }
  }
  return null
}

export function checkDependency(tasks, from, to) {
  const byId = new Map(tasks.map(task => [task.taskId, task]))
  const parent = byId.get(from)
  const child = byId.get(to)
  if (!parent || !child) return { error: '请选择当前项目中的两个任务。' }
  if (from === to) return { error: '任务不能依赖自身。' }
  if (!acceptsDependencies(child)) return { error: '「' + child.title + '」已开工，当前状态无法修改前置任务。' }
  if ((child.prerequisiteIds || []).includes(from)) return { error: '这条依赖已经存在。' }
  if (parent.status === 'draft' && child.status !== 'draft') return { error: '已发布任务的前置任务必须先发布。' }

  const cycle = connectionCycle(byId, from, to)
  if (cycle) return { error: '任务依赖形成循环：' + cycle.map(id => byId.get(id).title).join(' → ') }
  const reviewChange = ['pending_review', 'recheck', 'approved'].includes(child.status)
  const timingWarning = Number.isFinite(parent.dueAt) && Number.isFinite(child.plannedStartAt) && parent.dueAt > child.plannedStartAt
  return {
    warning: reviewChange ? '目标已有成果，新增正式前置前需预览影响。'
      : timingWarning ? '前置任务的截止晚于后续的计划开工。' : ''
  }
}

export function taskEdgePath(x, y, toX, toY, nodes = [], { width, height } = {}) {
  if (toX > x || !nodes.length) {
    const bend = Math.max(29, Math.abs(toX - x) * .48)
    return `M ${x} ${y} C ${x + bend} ${y} ${toX - bend} ${toY} ${toX - 5} ${toY}`
  }

  const left = toX - 15
  const right = x + 15
  const tracks = [
    (y + toY) / 2, Math.min(y, toY) - height / 2 - 13, Math.max(y, toY) + height / 2 + 13,
    Math.min(...nodes.map(node => node.y)) - 13, Math.max(...nodes.map(node => node.y + height)) + 13
  ].filter(track => Math.abs(track - y) >= 12 && Math.abs(track - toY) >= 12)

  // Prefer the shortest track that keeps the return line outside the cards.
  const hits = (node, x1, x2, y1, y2) => x1 < node.x + width + 5 && x2 > node.x - 5 &&
    Math.min(y1, y2) < node.y + height + 5 && Math.max(y1, y2) > node.y - 5
  const routes = tracks.map(track => ({
    track,
    crossings: nodes.filter(node => hits(node, left, right, track, track) ||
      hits(node, right, right, y, track) || hits(node, left, left, track, toY)).length,
    distance: Math.abs(track - y) + Math.abs(track - toY)
  }))
  routes.sort((a, b) => a.crossings - b.crossings || a.distance - b.distance)
  const { track } = routes[0]
  const outbound = Math.sign(track - y) * 6
  const inbound = Math.sign(toY - track) * 6
  return `M ${x} ${y} H ${right - 6} Q ${right} ${y} ${right} ${y + outbound}
    V ${track - outbound} Q ${right} ${track} ${right - 6} ${track}
    H ${left + 6} Q ${left} ${track} ${left} ${track + inbound}
    V ${toY - inbound} Q ${left} ${toY} ${left + 6} ${toY} H ${toX - 5}`
}

export function checkCanvasLink(tasks, from, to) {
  const target = tasks.find(task => task.taskId === to)
  if (target?.status !== 'approved') {
    const result = { kind: 'dependency', ...checkDependency(tasks, from, to) }
    if (result.error) return result
    const cycle = canvasCycle(tasks, from, to)
    return cycle ? { ...result, error: '工作网络连线形成循环：' + cycle } : result
  }
  const kind = 'reference'
  const source = tasks.find(task => task.taskId === from)
  if (!source) return { kind, error: '请选择当前项目中的两个任务。' }
  if (from === to) return { kind, error: '任务不能关联自身。' }
  if (source.status === 'draft') return { kind, error: '来源任务发布后才可以添加关联标记。' }
  if (target.prerequisiteIds?.includes(from)) return { kind, error: '这两个任务已有同方向的前置关系。' }
  if (target.referenceFromIds?.includes(from)) return { kind, error: '这条关联标记已经存在。' }
  const cycle = canvasCycle(tasks, from, to)
  if (cycle) return { kind, error: '工作网络连线形成循环：' + cycle }
  return { kind, warning: '松手保存为关联标记，仅作记录。' }
}

function canvasCycle(tasks, from, to) {
  const byId = new Map(tasks.map(task => [task.taskId, task]))
  return connectionCycle(byId, from, to, true)?.map(id => byId.get(id).title).join(' → ')
}

function relationshipsForLayout(tasks) {
  const ordered = tasks.map(task => ({ ...task, prerequisiteIds: [...(task.prerequisiteIds ?? [])] }))
  const byId = new Map(ordered.map(task => [task.taskId, task]))
  const backLinks = []
  for (const target of ordered) {
    for (const from of target.referenceFromIds ?? []) {
      if (!byId.has(from) || from === target.taskId || target.prerequisiteIds.includes(from)) continue
      if (connectionCycle(byId, from, target.taskId)) backLinks.push([from, target.taskId])
      else target.prerequisiteIds.push(from)
    }
  }
  return { ordered, backLinks }
}

export function arrangeTaskPositions(tasks, { width, height, columnStep, rowStep, margin }) {
  const { ordered: visualTasks, backLinks } = relationshipsForLayout(tasks)
  const { layers, unresolved } = taskLayers(visualTasks)
  if (unresolved.length) throw new Error('依赖中有循环，无法自动整理。')
  if (!layers.length) return {}
  const ordered = orderTaskLayers(visualTasks, layers)
  const nodes = new Map(visualTasks.map(task => [task.taskId, { parents: [], children: [] }]))
  for (const task of visualTasks) {
    const child = nodes.get(task.taskId)
    for (const id of task.prerequisiteIds || []) {
      const parent = nodes.get(id)
      if (!parent) continue
      child.parents.push(parent)
      parent.children.push(child)
    }
  }
  const maxRows = Math.max(...ordered.map(layer => layer.length))
  const layout = ordered.map((layer, level) => layer.map((id, row) => Object.assign(nodes.get(id), {
    level, x: margin + level * columnStep, y: margin + ((maxRows - layer.length) / 2 + row) * rowStep
  })))
  const markers = backLinks.map(([from, to]) => ({ from: nodes.get(from), to: nodes.get(to) }))
  placeAroundDependencies([...nodes.values()], layout, { width, height, rowStep, margin, markers })
  return Object.fromEntries([...nodes].map(([id, { x, y }]) => [id, { x, y }]))
}

// The canvas draws each dependency as a cubic with horizontal tangents at both ports.
function curveSample(edge, x) {
  const bend = Math.max(29, (edge.to.x - edge.left) * 0.48)
  const right = edge.to.x - 5
  let low = 0
  let high = 1
  for (let iteration = 0; iteration < 15; iteration++) {
    const t = (low + high) / 2
    const s = 1 - t
    const curveX = s ** 3 * edge.left + 3 * s ** 2 * t * (edge.left + bend)
      + 3 * s * t ** 2 * (edge.to.x - bend) + t ** 3 * right
    if (curveX < x) low = t
    else high = t
  }
  const t = (low + high) / 2
  return t * t * (3 - 2 * t)
}

function placeAroundDependencies(nodes, layers, { width, height, rowStep, margin, markers }) {
  const edges = nodes.flatMap(from => from.children.map(to => ({
    from, to, left: from.x + width, right: to.x - 5,
  })))
  if (edges.length + markers.length < 2 || nodes.length > 48 || edges.length + markers.length > 180) return

  // Offsets for each horizontal sample stay constant as cards move vertically.
  const obstacles = edges.flatMap(edge => nodes.filter(node => node !== edge.from && node !== edge.to
    && node.x < edge.right && node.x + width > edge.left)
    .map(node => ({
      node, edge,
      enter: curveSample(edge, Math.max(edge.left, node.x)),
      exit: curveSample(edge, Math.min(edge.right, node.x + width)),
    })))
  const edgePairs = []
  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      const a = edges[i]
      const b = edges[j]
      const left = Math.max(a.left, b.left) + (a.from === b.from ? 23 : 1)
      const right = Math.min(a.right, b.right) - (a.to === b.to ? 23 : 1)
      if (right - left < 9) continue
      const samples = Array.from({ length: 7 }, (_, index) => {
        const x = left + (right - left) * index / 6
        return [curveSample(a, x), curveSample(b, x)]
      })
      edgePairs.push({ a, b, samples })
    }
  }
  if (!obstacles.length && !edgePairs.length && !markers.length) return

  const yAt = (edge, fraction) => edge.from.y + (edge.to.y - edge.from.y) * fraction
  function score() {
    let cost = 0
    for (const {node, edge, enter, exit} of obstacles) {
      const y1 = yAt(edge, enter)
      const y2 = yAt(edge, exit)
      const cardCenter = node.y
      if (Math.min(y1, y2) < cardCenter + height / 2 + 8 &&
          Math.max(y1, y2) > cardCenter - height / 2 - 8) cost += 160
    }
    for (const {a, b, samples} of edgePairs) {
      let lowest = Infinity
      let highest = -Infinity
      for (const [atA, atB] of samples) {
        const gap = yAt(a, atA) - yAt(b, atB)
        lowest = Math.min(lowest, gap)
        highest = Math.max(highest, gap)
        if (Math.abs(gap) < 12) cost += 1
      }
      if (lowest < -2 && highest > 2) cost += 22
    }
    let top = Infinity
    let bottom = -Infinity
    for (const node of nodes) {
      top = Math.min(top, node.y)
      bottom = Math.max(bottom, node.y)
    }
    cost += (bottom - top) / 40
    for (const edge of edges) cost += Math.abs(edge.to.y - edge.from.y) / 240
    for (const marker of markers) cost += Math.abs(marker.to.y - marker.from.y) / 240
    return cost
  }

  const initial = nodes.map(node => node.y)
  const step = rowStep / 4
  const extra = Math.min(7, layers.length + 1) * 2 * step
  const limit = Math.max(...initial) + extra
  const order = [...nodes].sort((a, b) => (b.parents.length + b.children.length) - (a.parents.length + a.children.length))
  const starts = [() => 0, node => node.level % 2 * 3 * step, node => (layers.length - 1 - node.level) % 3 * 2 * step]
  const evaluationCost = obstacles.length + edgePairs.length * 7 + edges.length + markers.length
  const budgetPerStart = Math.max(24, Math.floor(1_000_000 / (starts.length * evaluationCost)))
  let best = initial
  let bestCost = score()
  for (const offset of starts) {
    nodes.forEach((node, index) => { node.y = initial[index] + offset(node) })
    let cost = score()
    let remaining = budgetPerStart
    for (let pass = 0; pass < 4 && remaining > 0; pass++) {
      const previousCost = cost
      for (const node of order) {
        const neighbors = layers[node.level]
        let row = node.y
        for (let candidate = margin; candidate <= limit && remaining > 0; candidate += step) {
          if (neighbors.some(peer => peer !== node && Math.abs(peer.y - candidate) < rowStep)) continue
          node.y = candidate
          remaining--
          const candidateCost = score()
          if (candidateCost + 0.001 < cost) {
            cost = candidateCost
            row = candidate
          }
        }
        node.y = row
        if (!remaining) break
      }
      if (cost === previousCost) break
    }
    if (cost < bestCost) {
      best = nodes.map(node => node.y)
      bestCost = cost
    }
  }
  const shift = Math.min(...best) - margin
  nodes.forEach((node, index) => { node.y = best[index] - shift })
}
