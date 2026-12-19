import assert from 'node:assert/strict'
import test from 'node:test'
import { formatDependencyError, orderTaskLayers, taskLayers, withPrerequisites } from '../services/task-network.mjs'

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
