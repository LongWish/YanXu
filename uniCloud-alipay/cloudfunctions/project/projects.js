const { randomBytes } = require('crypto')
const {
  all, command, db, ensure, getDoc, hash, identifier, inTransaction, member, page, projectWrite,
  requiredText, timestamp
} = require('./db')

function projectFields({ name, goal, dueAt }) {
  return {
    name: requiredText(name, '项目名称', 100),
    goal: requiredText(goal, '项目目标', 4000),
    dueAt: timestamp(dueAt)
  }
}

function projectView(project, role) {
  const { _id, name, goal, createdBy, startedAt, dueAt } = project
  return { projectId: _id, name, goal, createdBy, startedAt, dueAt, role }
}

module.exports = {
  async createProject(uid, input) {
    const createRequestId = requiredText(input.requestId, '请求标识', 128)
    const fields = projectFields(input)
    const projectId = identifier(uid, createRequestId)
    const startedAt = Date.now()
    const project = { _id: projectId, ...fields, createdBy: uid, startedAt, createRequestId, revision: 0 }
    const existing = async () => {
      const row = await getDoc(db, 'projects', projectId)
      return row && projectView(row, 'owner')
    }
    const previous = await existing()
    if (previous) return previous
    ensure(fields.dueAt > startedAt, 'INVALID_INPUT', '项目截止时间必须晚于创建时间')
    try {
      await inTransaction(async transaction => {
        await transaction.collection('projects').add(project)
        await transaction.collection('project_members').add({
          _id: identifier(projectId, uid), projectId, uid, role: 'owner', joinedAt: startedAt
        })
      })
    } catch (error) {
      const saved = await existing()
      if (saved) return saved
      throw error
    }
    return projectView(project, 'owner')
  },

  async listMyProjects(uid, input) {
    const filter = { uid }
    if (input.managedOnly === true) filter.role = command.in(['owner', 'admin'])
    const result = await page('project_members', filter, input, [['joinedAt', 'desc']])
    const items = await Promise.all(result.items.map(async row => {
      const project = await getDoc(db, 'projects', row.projectId)
      return project && projectView(project, row.role)
    }))
    return { items: items.filter(Boolean), nextOffset: result.nextOffset }
  },

  async getProject(uid, { projectId }) {
    projectId = requiredText(projectId, '项目 ID', 128)
    const row = await member(db, projectId, uid)
    const project = await getDoc(db, 'projects', projectId)
    ensure(project, 'NOT_FOUND', '项目不存在')
    return projectView(project, row.role)
  },

  async updateProject(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const fields = projectFields(input)
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, ['owner'])
      ensure(fields.dueAt > project.startedAt, 'INVALID_INPUT', '项目截止时间必须晚于开始时间')
      if (fields.dueAt < project.dueAt) {
        const tasks = await all('tasks', { projectId, dueAt: command.gt(fields.dueAt) })
        ensure(tasks.length === 0, 'DEADLINE_CONFLICT', '有任务晚于新的项目截止时间',
          { tasks: tasks.map(({ _id, title, dueAt }) => ({ taskId: _id, title, dueAt })) })
      }
      await transaction.collection('projects').doc(projectId).update(fields)
      return projectView({ ...project, ...fields }, 'owner')
    })
  },

  async listMembers(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    await member(db, projectId, uid)
    const result = await page('project_members', { projectId }, input, [['joinedAt', 'asc']])
    const uids = result.items.map(row => row.uid)
    if (!uids.length) return result
    const { data } = await db.collection('uni-id-users').where({ _id: command.in(uids) })
      .field({ _id: true, nickname: true, avatar_file: true, avatar: true }).limit(uids.length).get()
    const profiles = new Map(data.map(row => [row._id, row]))
    return {
      ...result,
      items: result.items.map(({ uid, role, joinedAt }) => {
        const profile = profiles.get(uid) || {}
        return { uid, role, joinedAt, nickname: profile.nickname || '组员', avatar: profile.avatar_file || profile.avatar || null }
      })
    }
  },

  async rotateInvite(uid, { projectId }) {
    projectId = requiredText(projectId, '项目 ID', 128)
    const code = randomBytes(9).toString('hex').toUpperCase()
    return projectWrite(projectId, async transaction => {
      await member(transaction, projectId, uid, ['owner'])
      const expiresAt = Date.now() + 7 * 86400000
      await transaction.collection('project_invites').doc(projectId).set({ codeHash: hash(code), expiresAt })
      return { projectId, code, expiresAt }
    })
  },

  async joinProject(uid, { code }) {
    const codeHash = hash(requiredText(code, '邀请码', 128).toUpperCase())
    const { items: [invite] } = await page('project_invites', { codeHash }, { limit: 1 })
    ensure(invite, 'INVITE_INVALID', '请向组长获取新的邀请码')
    return projectWrite(invite._id, async (transaction, project) => {
      const live = await getDoc(transaction, 'project_invites', invite._id)
      ensure(live && live.codeHash === codeHash && live.expiresAt > Date.now(),
        'INVITE_INVALID', '请向组长获取新的邀请码')
      const _id = identifier(invite._id, uid)
      const existing = await getDoc(transaction, 'project_members', _id)
      if (!existing) {
        await transaction.collection('project_members').add({
          _id, projectId: invite._id, uid, role: 'member', joinedAt: Date.now()
        })
      }
      return { ...projectView(project, existing ? existing.role : 'member'), alreadyMember: Boolean(existing) }
    })
  },

  async setMemberRole(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const targetUid = requiredText(input.uid, '成员 ID', 128)
    const { role } = input
    ensure(['admin', 'member'].includes(role), 'INVALID_INPUT', '成员角色不正确')
    return projectWrite(projectId, async transaction => {
      await member(transaction, projectId, uid, ['owner'])
      const target = await member(transaction, projectId, targetUid, ['admin', 'member'])
      if (role !== target.role) {
        await transaction.collection('project_members').doc(target._id).update({ role })
      }
      return { projectId, uid: targetUid, role }
    })
  }
}
