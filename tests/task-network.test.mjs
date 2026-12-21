import assert from 'node:assert/strict'
import test from 'node:test'
import { arrangeTaskPositions, checkCanvasLink, checkDependency, formatDependencyError, orderTaskLayers, taskEdgePath, taskLayers, withPrerequisites } from '../services/task-network.mjs'

const task = (taskId, ...prerequisiteIds) => ({ taskId, prerequisiteIds })

test('orders chains, parallel dependencies, multiple roots and unrelated tasks', () => {
  assert.deepEqual(taskLayers([
    task('finish', 'middle', 'peer'), task('middle', 'start'), task('start'),
    task('peer', 'start'), task('independent')
  ]), { layers: [['start', 'independent'], ['middle', 'peer'], ['finish']], unresolved: [] })
})

test('marks cycles and their dependents as unresolved without hiding the rest', () => {
  assert.deepEqual(taskLayers([
    task('root'), task('a', 'b'), task('b', 'a'), task('c', 'b')
  ]), { layers: [['root']], unresolved: ['a', 'b', 'c'] })
})

test('handles empty lists, repeated prerequisites and unavailable task references', () => {
  assert.deepEqual(taskLayers([]), { layers: [], unresolved: [] })
  assert.deepEqual(taskLayers([task('a'), task('b', 'a', 'a', 'unknown')]), {
    layers: [['a'], ['b']], unresolved: []
  })
})

test('keeps parallel chains in the order of their upstream tasks', () => {
  const tasks = [
    task('goal'), task('experiment', 'goal'), task('literature', 'goal'), task('data', 'goal'),
    task('chart', 'data'), task('review', 'experiment'), task('analysis', 'literature'),
    task('report', 'chart', 'review', 'analysis')
  ]
  const { layers } = taskLayers(tasks)
  assert.deepEqual(orderTaskLayers(tasks, layers), [
    ['goal'], ['experiment', 'literature', 'data'], ['review', 'analysis', 'chart'], ['report']
  ])
  assert.deepEqual(layers[2], ['chart', 'review', 'analysis'])
})

test('draws the draft without changing the saved graph', () => {
  const tasks = [task('a'), task('b'), task('c', 'a')]
  const draft = withPrerequisites(tasks, 'c', ['b'])
  assert.deepEqual(tasks[2].prerequisiteIds, ['a'])
  assert.deepEqual(draft[2].prerequisiteIds, ['b'])
  assert.equal(tasks[0], draft[0])
})

test('shows task titles for a rejected cycle and preserves other server errors', () => {
  const error = { code: 'DEPENDENCY_CYCLE', data: { cycle: ['a', 'b', 'a'] } }
  assert.equal(formatDependencyError(error, { a: '整理数据', b: '制图' }), '任务依赖形成循环：整理数据 → 制图 → 整理数据')
  assert.equal(formatDependencyError({ code: 'VERSION_CONFLICT', message: '请刷新' }, {}), '请刷新')
})


test('preflights dependency edits without mutating the graph', () => {
  const tasks = [
    { ...task('a'), title: '整理数据', status: 'ready', dueAt: 100 },
    { ...task('b', 'a'), title: '绘图', status: 'waiting' },
    { ...task('c', 'b'), title: '分析', status: 'approved', plannedStartAt: 50 },
    { ...task('d'), title: '草稿', status: 'draft' },
    { ...task('e'), title: '进行中', status: 'in_progress' },
    { ...task('f'), title: '编写报告', status: 'ready', plannedStartAt: 50 }
  ]
  assert.match(checkDependency(tasks, 'c', 'a').error, /整理数据 → 绘图 → 分析 → 整理数据/)
  assert.match(checkDependency(tasks, 'a', 'a').error, /自身/)
  assert.match(checkDependency(tasks, 'a', 'b').error, /已经存在/)
  assert.match(checkDependency(tasks, 'd', 'b').error, /先发布/)
  assert.match(checkDependency(tasks, 'a', 'e').error, /已开工/)
  assert.match(checkDependency(tasks, 'a', 'c').warning, /预览影响/)
  assert.match(checkDependency(tasks, 'a', 'f').warning, /晚于/)
  assert.deepEqual(tasks[2].prerequisiteIds, ['b'])
})

test('canvas connections reject cycles that combine prerequisites and markers', () => {
  const tasks = [
    { ...task('approved'), title: '已通过', status: 'approved', referenceFromIds: ['noted'] },
    { ...task('downstream', 'approved'), title: '后续', status: 'ready' },
    { ...task('draft'), title: '草稿', status: 'draft' },
    { ...task('noted'), title: '已有标记', status: 'ready' }
  ]
  assert.match(checkDependency(tasks, 'downstream', 'approved').error, /形成循环/)
  const marker = checkCanvasLink(tasks, 'downstream', 'approved')
  assert.equal(marker.kind, 'reference')
  assert.equal(marker.error, '工作网络连线形成循环：已通过 → 后续 → 已通过')
  assert.equal(checkCanvasLink(tasks, 'approved', 'noted').error, '工作网络连线形成循环：已有标记 → 已通过 → 已有标记')
  assert.match(checkCanvasLink(tasks, 'downstream', 'approved').error, /循环/)
  assert.equal(checkCanvasLink(tasks, 'noted', 'downstream').kind, 'dependency')
  assert.match(checkCanvasLink(tasks, 'approved', 'approved').error, /自身/)
  assert.match(checkCanvasLink(tasks, 'draft', 'approved').error, /发布/)
  assert.match(checkCanvasLink(tasks, 'noted', 'approved').error, /已经存在/)
  assert.match(checkCanvasLink(tasks, 'approved', 'downstream').error, /已经存在/)
  assert.deepEqual(taskLayers(tasks).unresolved, [])
})

test('arrangement places related markers in sequence while keeping workflow layers and handling a visual loop', () => {
  const metrics = { width: 204, height: 102, columnStep: 296, rowStep: 146, margin: 28 }
  const a = { ...task('a'), referenceFromIds: ['c'] }
  const b = { ...task('b', 'a') }
  const c = { ...task('c'), referenceFromIds: ['b'] }
  const layout = arrangeTaskPositions([a, b, c], metrics)
  assert.ok(layout.a.x < layout.b.x)
  assert.notEqual(layout.b.x, layout.c.x)
  assert.deepEqual(taskLayers([a, b, c]).layers, [['a', 'c'], ['b']])
  assert.deepEqual(a.prerequisiteIds, [])
  assert.deepEqual(c.prerequisiteIds, [])
  assert.deepEqual(arrangeTaskPositions([a, b, c], metrics), layout)
})

test('one-click arrangement keeps dependency layers and separates cards from a long edge', () => {
  const tasks = [task('a'), task('b', 'a'), task('c', 'b', 'a')]
  const sizes = { width: 204, height: 102, columnStep: 296, rowStep: 146, margin: 28 }
  const positions = arrangeTaskPositions(tasks, sizes)
  assert.equal(positions.b.x - positions.a.x, sizes.columnStep)
  assert.equal(positions.c.x - positions.b.x, sizes.columnStep)
  // On a straight-through dependency, the intervening card must move off the line.
  assert.ok(positions.b.y > Math.max(positions.a.y, positions.c.y) + sizes.height / 2 ||
    positions.b.y < Math.min(positions.a.y, positions.c.y) - sizes.height / 2)
  assert.deepEqual(arrangeTaskPositions(tasks, sizes), positions)
  assert.throws(() => arrangeTaskPositions([task('a', 'b'), task('b', 'a')], sizes), /循环/)
})

test('a return line uses an open track between the cards or moves around an obstruction', () => {
  const from = { x: 410, y: 80 }
  const to = { x: 140, y: 226 }
  const dimensions = { width: 204, height: 102 }
  const route = obstacles => taskEdgePath(614, 131, 140, 277, [from, to, ...obstacles], dimensions)
  assert.match(route([]), /Q 629 204 623 204/)
  assert.match(route([{ x: 350, y: 190 }]), /Q 629 67 623 67/)
  assert.match(route([]), /^M 614 131 .* H 135$/s)
})

test('the receiving task determines whether a link becomes a prerequisite or a marker', () => {
  const tasks = [
    { taskId: 'source', title: '已通过的图表', status: 'approved' },
    { taskId: 'recheck', title: '待复核的结果', status: 'recheck' },
    { taskId: 'approved', title: '已通过的汇报', status: 'approved' }
  ]
  const formal = checkCanvasLink(tasks, 'source', 'recheck')
  assert.equal(formal.kind, 'dependency')
  assert.match(formal.warning, /正式前置.*预览影响/)
  assert.equal(checkCanvasLink(tasks, 'source', 'approved').kind, 'reference')
})
