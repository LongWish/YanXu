const { randomBytes } = require('crypto')
const {
  activeMemberStatus, activeRecord, all, command, db, ensure, getDoc, hash, identifier, inTransaction,
  isActiveMember, member, page, projectWrite,
  requireActiveProject, requiredText, restoreWindow, timestamp
} = require('./db')
const { preferenceCollection, taskModes, userWorkflow, workflowInput, workflowOf } = require('./workflow')
const { requireReusableTarget } = require('./deletion-jobs')
const { completedProjects } = require('./project-completion')

function projectFields({ name, goal }) {
  return {
    name: requiredText(name, '项目名称', 100),
    goal: requiredText(goal, '项目目标', 4000)
  }
}

function projectView(project, role) {
  const { _id, name, goal, createdBy, startedAt, dueAt } = project
  return { projectId: _id, name, goal, createdBy, startedAt, dueAt: dueAt ?? null, revision: project.revision,
    recheckPolicy: project.recheckPolicy ?? 'preserve', workflow: workflowOf(project), role }
}

function workflowChange(project, input) {
  const workflow = workflowInput(input.workflow)
  ensure((workflowOf(project).preset === 'personal') === (workflow.preset === 'personal'),
    'PERSONAL_PROJECT_TYPE_LOCKED', '已有项目不能在个人和协作类型之间转换')
  return workflow
}

function deletedProjectView(project) {
  return { ...projectView(project, 'owner'), deletedAt: project.deletedAt,
    restoreUntil: project.deletedAt + restoreWindow, purgeJobId: project.purgeJobId ?? null }
}

async function memberPage(filter, input, withDeparture = false) {
  const result = await page('project_members', filter, input, [['joinedAt', 'asc']])
  const uids = result.items.map(row => row.uid)
  if (!uids.length) return result
  const { data } = await db.collection('uni-id-users').where({ _id: command.in(uids) })
    .field({ _id: true, nickname: true, avatar_file: true, avatar: true }).limit(uids.length).get()
  const profiles = new Map(data.map(row => [row._id, row]))
  return {
    ...result,
    items: result.items.map(({ uid, role, status = 'active', joinedAt, lastDeparture, rejoinAllowed }) => {
      const profile = profiles.get(uid) || {}
      return {
        uid, role, status, joinedAt, nickname: profile.nickname || '组员',
        avatar: profile.avatar_file || profile.avatar || null,
        ...(withDeparture ? { lastDeparture, rejoinAllowed: rejoinAllowed === true } : {})
      }
    })
  }
}

async function depart(projectId, actorUid, targetUid, status) {
  return projectWrite(projectId, async transaction => {
    if (status === 'removed') await member(transaction, projectId, actorUid, ['owner'])
    const target = await member(transaction, projectId, targetUid)
    ensure(target.role !== 'owner', 'OWNER_TRANSFER_REQUIRED', '组长请先转让项目')

    // projectWrite fences assignments and approvals before checking outstanding work.
    const unfinished = await all('tasks', {
      projectId, assigneeUid: targetUid,
      deletedAt: activeRecord(),
      status: command.in(['not_started', 'in_progress', 'changes_requested', 'pending_review', 'recheck'])
    })
    ensure(unfinished.length === 0, 'MEMBER_HAS_UNFINISHED_TASKS', '请先完成审核或交接未通过的任务', {
      tasks: unfinished.map(({ _id, title, status }) => ({ taskId: _id, title, status }))
    })
    const lastDeparture = { status, at: Date.now(), by: actorUid, role: target.role }
    await transaction.collection('project_members').doc(target._id).update({
      status, lastDeparture, rejoinAllowed: false
    })
    return { projectId, uid: targetUid, status, lastDeparture }
  })
}

module.exports = {
  async createProject(uid, input) {
    const createRequestId = requiredText(input.requestId, '请求标识', 128)
    const fields = { ...projectFields(input), dueAt: input.dueAt == null ? null : timestamp(input.dueAt) }
    const projectId = identifier(uid, createRequestId)
    const startedAt = Date.now()
    const existing = async () => {
      const row = await getDoc(db, 'projects', projectId)
      if (!row) return null
      const relationship = await member(db, projectId, uid)
      return projectView(row, relationship.role)
    }
    const previous = await existing()
    if (previous) return previous
    await requireReusableTarget('project', projectId)
    const workflow = input.workflow === undefined ? await userWorkflow(uid) : workflowInput(input.workflow)
    const project = { _id: projectId, ...fields, createdBy: uid, startedAt, createRequestId, revision: 0, workflow }
    ensure(fields.dueAt === null || fields.dueAt > startedAt, 'INVALID_INPUT', '项目截止时间必须晚于创建时间')
    try {
      await inTransaction(async transaction => {
        await transaction.collection('projects').add(project)
        await transaction.collection('project_members').add({
          _id: identifier(projectId, uid), projectId, uid, role: 'owner', status: 'active', joinedAt: startedAt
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
    const filter = { uid, status: activeMemberStatus() }
    if (input.managedOnly === true) filter.role = command.in(['owner', 'admin'])
    const result = await page('project_members', filter, input, [['joinedAt', 'desc']])
    const items = await Promise.all(result.items.map(async row => {
      const project = await getDoc(db, 'projects', row.projectId)
      return project && !project.deletedAt && projectView(project, row.role)
    }))
    const visible = items.filter(Boolean)
    const completed = await completedProjects(visible.map(item => item.projectId))
    return { items: visible.map(item => ({ ...item, completed: completed.has(item.projectId) })), nextOffset: result.nextOffset }
  },

  async getProject(uid, { projectId }) {
    projectId = requiredText(projectId, '项目 ID', 128)
    const row = await member(db, projectId, uid)
    const project = await getDoc(db, 'projects', projectId)
    requireActiveProject(project)
    return projectView(project, row.role)
  },

  async getWorkflowPreferences(uid) {
    return { workflow: await userWorkflow(uid) }
  },

  async setWorkflowPreferences(uid, input) {
    const workflow = workflowInput(input.workflow)
    await db.collection(preferenceCollection).doc(uid).set({ workflow })
    return { workflow }
  },

  async previewProjectWorkflow(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    await member(db, projectId, uid, ['owner'])
    const project = await getDoc(db, 'projects', projectId)
    requireActiveProject(project)
    const workflow = workflowChange(project, input)
    const live = await getDoc(db, 'projects', projectId)
    ensure(live?.revision === project.revision, 'WORKFLOW_PREVIEW_STALE', '项目已更新，请重新预览')
    return { workflow, revision: project.revision,
      confirmation: identifier('project-workflow', uid, projectId, project.revision, workflow),
      eligibleTasks: [] }
  },

  async setProjectWorkflow(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, ['owner'])
      const workflow = workflowChange(project, input)
      ensure(input.revision === project.revision - 1 &&
        input.confirmation === identifier('project-workflow', uid, projectId, input.revision, workflow),
      'WORKFLOW_PREVIEW_STALE', '项目或配置已更新，请重新预览')
      // Preserve the old behavior of tasks created before modes were stored on each task.
      const legacyTaskWorkflow = project.legacyTaskWorkflow ?? taskModes(workflowOf(project))
      await transaction.collection('projects').doc(projectId).update({ workflow, legacyTaskWorkflow })
      return projectView({ ...project, workflow }, 'owner')
    })
  },

  async deleteProject(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, ['owner'])
      ensure(!project.deletedAt, 'PROJECT_DELETED', '项目已删除')
      ensure(project.revision - 1 === input.revision, 'VERSION_CONFLICT', '项目已更新，请刷新')
      const deletedAt = Date.now()
      const fields = { deletedAt, deletedBy: uid }
      await transaction.collection('projects').doc(projectId).update(fields)
      const invite = await getDoc(transaction, 'project_invites', projectId)
      if (invite) await transaction.collection('project_invites').doc(projectId).update({ expiresAt: deletedAt })
      return deletedProjectView({ ...project, ...fields })
    }, { includeDeleted: true })
  },

  async listDeletedProjects(uid, input) {
    const result = await page('projects', { deletedBy: uid, deletedAt: command.gt(0) }, input, [['deletedAt', 'desc']])
    return { ...result, items: result.items.map(deletedProjectView) }
  },

  async restoreProject(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, ['owner'])
      ensure(project.deletedAt, 'PROJECT_NOT_DELETED', '项目不在回收站')
      ensure(!project.purgeJobId, 'PURGE_IN_PROGRESS', '项目正在永久清理')
      ensure(project.revision - 1 === input.revision, 'VERSION_CONFLICT', '项目已更新，请刷新')
      ensure(Date.now() < project.deletedAt + restoreWindow, 'RESTORE_EXPIRED', '项目已超过可恢复期限')
      await transaction.collection('projects').doc(projectId).update({ deletedAt: null, deletedBy: null })
      return projectView(project, 'owner')
    }, { includeDeleted: true })
  },

  async updateProject(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const fields = projectFields(input)
    if (input.dueAt !== undefined) fields.dueAt = input.dueAt === null ? null : timestamp(input.dueAt)
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, ['owner'])
      if (Number.isFinite(fields.dueAt)) {
        ensure(fields.dueAt > project.startedAt, 'INVALID_INPUT', '项目截止时间必须晚于开始时间')
        if (project.dueAt == null || fields.dueAt < project.dueAt) {
          const tasks = await all('tasks', { projectId, deletedAt: activeRecord(),
            dueAt: command.gt(fields.dueAt), status: command.neq('draft') })
          ensure(tasks.length === 0, 'DEADLINE_CONFLICT', '有已派发任务晚于新的项目截止时间',
            { tasks: tasks.map(({ _id, title, dueAt }) => ({ taskId: _id, title, dueAt })) })
        }
      }
      await transaction.collection('projects').doc(projectId).update(fields)
      return projectView({ ...project, ...fields }, 'owner')
    })
  },

  async setRecheckPolicy(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const { recheckPolicy } = input
    ensure(['preserve', 'automatic', 'owner_confirmation'].includes(recheckPolicy),
      'INVALID_INPUT', '复核策略无效')
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, ['owner'])
      await transaction.collection('projects').doc(projectId).update({ recheckPolicy })
      return projectView({ ...project, recheckPolicy }, 'owner')
    })
  },

  async listMembers(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    await member(db, projectId, uid)
    const filter = { projectId }
    if (input.includeFormer !== true) filter.status = activeMemberStatus()
    return memberPage(filter, input)
  },

  async listMemberHistory(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    await member(db, projectId, uid, ['owner'])
    return memberPage({ projectId, lastDeparture: command.exists(true) }, input, true)
  },

  async rotateInvite(uid, { projectId }) {
    projectId = requiredText(projectId, '项目 ID', 128)
    const code = randomBytes(9).toString('hex').toUpperCase()
    return projectWrite(projectId, async (transaction, project) => {
      await member(transaction, projectId, uid, ['owner'])
      ensure(workflowOf(project).preset !== 'personal', 'PERSONAL_PROJECT', '个人项目不能邀请成员')
      const expiresAt = Date.now() + 7 * 86400000
      await transaction.collection('project_invites').doc(projectId).set({ codeHash: hash(code), expiresAt })
      return { projectId, code, expiresAt }
    })
  },

  async joinProject(uid, { code }) {
    const codeHash = hash(requiredText(code, '邀请码', 128).toUpperCase())
    const { items: [invite] } = await page('project_invites', { codeHash }, { limit: 1 })
    ensure(invite && invite.expiresAt > Date.now(), 'INVITE_INVALID', '请向组长获取新的邀请码')
    return projectWrite(invite._id, async (transaction, project) => {
      ensure(workflowOf(project).preset !== 'personal', 'INVITE_INVALID', '请向组长获取新的邀请码')
      const live = await getDoc(transaction, 'project_invites', invite._id)
      ensure(live && live.codeHash === codeHash && live.expiresAt > Date.now(),
        'INVITE_INVALID', '请向组长获取新的邀请码')
      const _id = identifier(invite._id, uid)
      const existing = await getDoc(transaction, 'project_members', _id)
      if (isActiveMember(existing)) return { ...projectView(project, existing.role), alreadyMember: true }
      const allowed = !existing || existing.status === 'left' ||
        (existing.status === 'removed' && existing.rejoinAllowed === true)
      ensure(allowed, 'REJOIN_BLOCKED', '请联系组长恢复入组资格')
      if (!existing) {
        await transaction.collection('project_members').add({
          _id, projectId: invite._id, uid, role: 'member', status: 'active', joinedAt: Date.now()
        })
      } else {
        await transaction.collection('project_members').doc(_id).update({
          role: 'member', status: 'active', rejoinAllowed: false
        })
      }
      return { ...projectView(project, 'member'), alreadyMember: false }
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
  },

  async transferProjectOwner(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const targetUid = requiredText(input.uid, '接任成员 ID', 128)
    return projectWrite(projectId, async (transaction, project) => {
      const owner = await member(transaction, projectId, uid, ['owner'])
      ensure(workflowOf(project).preset !== 'personal', 'PERSONAL_PROJECT', '个人项目不能转让')
      const successor = await member(transaction, projectId, targetUid, ['admin', 'member'])
      const memberships = transaction.collection('project_members')
      await memberships.doc(owner._id).update({ role: 'member' })
      await memberships.doc(successor._id).update({ role: 'owner' })
      return { projectId, ownerUid: targetUid, previousOwnerUid: uid }
    })
  },

  async leaveProject(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    return depart(projectId, uid, uid, 'left')
  },

  async removeProjectMember(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const targetUid = requiredText(input.uid, '成员 ID', 128)
    return depart(projectId, uid, targetUid, 'removed')
  },

  async allowMemberRejoin(uid, input) {
    const projectId = requiredText(input.projectId, '项目 ID', 128)
    const targetUid = requiredText(input.uid, '成员 ID', 128)
    const { allowed = true } = input
    ensure(typeof allowed === 'boolean', 'INVALID_INPUT', '重新加入资格需为布尔值')
    return projectWrite(projectId, async transaction => {
      await member(transaction, projectId, uid, ['owner'])
      const id = identifier(projectId, targetUid)
      const target = await getDoc(transaction, 'project_members', id)
      ensure(target?.status === 'removed', 'MEMBER_NOT_REMOVED', '此账号没有被该项目移除')
      if ((target.rejoinAllowed === true) !== allowed) {
        await transaction.collection('project_members').doc(id).update({ rejoinAllowed: allowed })
      }
      return { projectId, uid: targetUid, status: 'removed', rejoinAllowed: allowed }
    })
  }
}
