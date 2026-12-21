// 仅适用于 yanxu 空间导入的两份演示数据。同名的用户项目不受影响。
const lab = '8de609ca4e26dbcb1c50c080ff834738'
const poster = 'adaaed54125c7ac7d58e1d9b8d6302cc'
const aliases = new Map([
  ['yanxu-test-user-01', '林悦'],
  ['yanxu-test-user-02', '陈一凡']
])

export function presentExamples(method, input, rows) {
  if (method === 'listMyProjects') {
    const a = rows.findIndex(row => row.projectId === lab)
    const b = rows.findIndex(row => row.projectId === poster)
    if (a < 0 || b < 0 || a < b) return rows
    const ordered = rows.slice()
    ordered[a] = rows[b]
    ordered[b] = rows[a]
    return ordered
  }
  if (!['listMembers', 'listMemberHistory'].includes(method) ||
      ![lab, poster].includes(input.projectId)) return rows
  return rows.map(row => aliases.has(row.uid) ? { ...row, nickname: aliases.get(row.uid) } : row)
}

// 云端任务 ID 在所有项目中唯一。只在首次打开画布时应用原型中的坐标。
const coordinates = new Map([
  ['3f2336dd8032b672a95b848fbd1ca7c2', { x: 39, y: 91 }], // 整理测量数据
  ['a38e314f850dc0f15f5766a14c4fe940', { x: 39, y: 258 }], // 核对测量单位
  ['e572135f1c8bb030fd09e59eb4f42ad3', { x: 299, y: 162 }], // 绘制结果图
  ['76c655a30f0b5bd10e5a96f884261d60', { x: 299, y: 360 }], // 整理实验结论
  ['af31d511d30d78f975091d0a755731f0', { x: 559, y: 188 }], // 制作汇报演示稿
  ['37e18e1269d6896466faef613b5022e7', { x: 559, y: 378 }], // 准备答疑材料
  ['77e6cda13cfaa64a1884e7073a42d53c', { x: 819, y: 188 }], // 进行小组彩排
  ['11501048da5e74110527a36daff7a8d1', { x: 819, y: 378 }], // 核对教室设备
  ['3e56ad523ed431aa12e3f6d3ccbca688', { x: 39, y: 91 }], // 确定海报展示提纲
])

export function exampleLayout(tasks) {
  return Object.fromEntries(tasks.flatMap(({ taskId }) => {
    const point = coordinates.get(taskId)
    return point ? [[taskId, { ...point }]] : []
  }))
}
