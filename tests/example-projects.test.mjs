import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { exampleLayout, presentExamples } from '../services/example-projects.mjs'

const lab = '8de609ca4e26dbcb1c50c080ff834738'
const poster = 'adaaed54125c7ac7d58e1d9b8d6302cc'
test('示例只替换两个项目中的测试用户显示名，不修改账号和权限', () => {
  const members = [{uid:'yanxu-test-user-01', nickname:'原名', role:'member'}, {uid:'yanxu-test-user-02'}, {uid:'other', nickname:'其他'}]
  for (const projectId of [lab,poster]) {
    const rows = presentExamples('listMembers', {projectId}, members)
    assert.deepEqual(rows.map(row=>row.nickname), ['林悦','陈一凡','其他'])
    assert.equal(rows[0].role,'member')
  }
  assert.equal(members[0].nickname,'原名')
  assert.equal(presentExamples('listMembers',{projectId:'other'},members),members)
})
test('仅调整两个样例的相对顺序，用户项目保持原位置', () => {
  const rows = [poster,'other',lab].map(projectId=>({projectId}))
  assert.deepEqual(presentExamples('listMyProjects',{},rows).map(p=>p.projectId),[lab,'other',poster])
  assert.equal(rows[0].projectId,poster)
})
test('同名任务不能继承演示坐标，拖动不修改默认坐标', () => {
  const taskId = '3f2336dd8032b672a95b848fbd1ca7c2'
  const tasks = [{taskId},{taskId:'other',title:'整理测量数据'}]
  exampleLayout(tasks)[taskId].x=100
  assert.deepEqual(exampleLayout(tasks),{[taskId]:{x:39,y:91}})
})

test('服务层 listAll 只对两份演示项目应用排序，并保持分页请求', async () => {
  const source = readFileSync(new URL('../services/project.js', import.meta.url), 'utf8')
    .replace("'./example-projects.mjs'", JSON.stringify(new URL('../services/example-projects.mjs', import.meta.url).href))
  const { listAll } = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'))
  const offsets = []
  globalThis.uniCloud = {
    importObject: () => ({
      async listMyProjects({ offset }) {
        offsets.push(offset)
        return offset === 0
          ? { errCode: 0, data: { items: [{ projectId: poster }, { projectId: 'other' }], nextOffset: 50, revision: 1 } }
          : { errCode: 0, data: { items: [{ projectId: lab }], nextOffset: null, revision: 1 } }
      }
    })
  }
  const rows = await listAll('listMyProjects', {})
  assert.deepEqual(rows.map(row => row.projectId), [lab, 'other', poster])
  assert.deepEqual(offsets, [0, 50])
  delete globalThis.uniCloud
})
