<template>
  <view class="workspace">
    <view class="masthead">
      <view class="wordmark"><text class="brand-mark">研</text><view>研序<text class="brand-en">YANXU</text></view></view>
      <picker class="project-picker" :range="projects" range-key="name" :disabled="busy || !projects.length" @change="pickProject">
        <view class="project-switch">{{ project?.name || '选择项目' }} <text aria-hidden="true">⌄</text></view>
      </picker>
      <view class="mast-actions"><button class="plain light" :disabled="busy" @click="editProject(false)">＋ 新建项目</button></view>
    </view>
    <view class="layout">
      <view class="rail" aria-label="项目导航">
        <button v-for="item in tabs" :key="item.id" class="rail-button" :class="{current: tab === item.id}" @click="tab = item.id">
          <text class="rail-icon" aria-hidden="true">{{ item.icon }}</text>{{ item.title }}
        </button>
      </view>
      <view class="main">
        <view v-if="failure" class="error" role="alert">{{ failure }}</view>
        <view v-if="busy && !project" class="panel empty">正在读取项目…</view>
        <view v-else-if="!project" class="panel empty">
          <text class="heading">还没有可管理的项目</text>
          <text class="muted">创建项目后，即可分配任务和编排依赖。</text>
          <button class="plain primary" @click="editProject(false)">新建项目</button>
        </view>
        <template v-if="project">
          <view class="intro">
            <view><text class="heading">{{ project.name }}</text><text class="muted">{{ project.goal }}</text></view>
            <view class="toolbar">
              <text class="metric"><text>{{ progress?.approved || 0 }}/{{ progress?.total || 0 }}</text> 通过</text>
              <text class="metric"><text>{{ progress?.overdue || 0 }}</text> 逾期</text>
              <button class="plain" :disabled="busy" @click="load">刷新</button>
              <button v-if="owner" class="plain" :disabled="busy" @click="editProject(true)">项目设置</button>
            </view>
          </view>

          <view v-if="tab === 'plan'" class="plan">
            <view class="task-list">
              <view class="between"><text class="section-title">任务</text><button class="plain" :disabled="busy" @click="editTask(null)">＋ 新建任务</button></view>
              <text v-if="!tasks.length" class="hint">任务发布前可先保存草稿。</text>
              <button v-for="item in tasks" :key="item.taskId" class="task-row" :class="{active: item.taskId === selectedId}" @click="selectedId = item.taskId">
                <text class="task-name">{{ item.title }}</text>
                <text class="hint">{{ names[item.assigneeUid] || '待分配' }} · {{ statusLabels[item.status] || item.status }}</text>
              </button>
            </view>
            <plan-graph :key="layoutKey || project.projectId" :layout-key="layoutKey" :tasks="tasks" :names="names" :selected-id="selectedId" :editable="!busy"
              @select="selectedId = $event" @open="openTask" @connect="connect" @disconnect="disconnect" />
            <view class="inspector">
              <template v-if="selected">
                <view class="between"><text class="section-title">{{ selected.title }}</text><text class="badge">{{ statusLabels[selected.status] || selected.status }}</text></view>
                <view class="facts">
                  <text>执行人</text><text>{{ names[selected.assigneeUid] || '待分配' }}</text>
                  <text>计划开始</text><text>{{ selected.plannedStartAt ? formatTime(selected.plannedStartAt) : '前置通过后' }}</text>
                  <text>截止时间</text><text>{{ selected.dueAt ? formatTime(selected.dueAt) : '未设置' }}</text>
                  <text>审核人</text><text>{{ reviewerText(selected) }}</text>
                </view>
                <view class="subsection"><text class="section-title">交付物与验收</text><text class="muted">{{ selected.deliverable || '未设置交付物' }}</text><text class="muted">{{ selected.acceptanceCriteria || '未设置验收要求' }}</text></view>
                <view class="subsection">
                  <text class="section-title">前置任务</text>
                  <button v-for="id in selected.prerequisiteIds" :key="id" class="task-row" @click="selectedId = id">{{ taskNames[id] || '前置任务' }}</button>
                  <text v-if="!selected.prerequisiteIds?.length" class="hint">无前置任务</text>
                  <text v-else-if="selected.blockingTaskIds?.length" class="hint">等待通过 · {{ selected.blockingTaskIds.map(id => taskNames[id] || id).join('、') }}</text>
                </view>
                <view class="subsection">
                  <text class="section-title">后续任务</text>
                  <button v-for="item in following" :key="item.taskId" class="task-row" @click="selectedId = item.taskId">{{ item.title }}</button>
                  <text v-if="!following.length" class="hint">无后续任务</text>
                </view>
                <view class="toolbar task-actions">
                  <button class="plain" :disabled="busy" @click="openTask(selected.taskId)">任务详情</button>
                  <button v-if="selected.status !== 'approved'" class="plain" :disabled="busy" @click="editTask(selected)">编辑任务</button>
                  <button v-if="selected.status === 'draft'" class="plain primary" :disabled="busy" @click="publish(selected)">发布任务</button>
                  <button v-else class="plain primary" @click="tab = 'delivery'">成果与审核</button>
                  <button v-if="selected.status === 'approved'" class="plain" :disabled="busy" @click="openRisk(selected, 'revoke_acceptance')">撤回验收</button>
                  <button v-if="reviewStates.includes(selected.status)" class="plain" :disabled="busy" @click="openRisk(selected, 'update_review_basis')">调整验收依据</button>
                </view>
              </template>
              <text v-else class="hint">选中任务查看计划和前置依赖。</text>
            </view>
          </view>

          <view v-else-if="tab === 'delivery'" class="panel">
            <view class="between"><text class="section-title">成果与审核</text><text class="hint">待处理 {{ reviews.length }}</text></view>
            <view v-for="item in reviews" :key="item.taskId" class="record">
              <view class="between"><text class="task-name">{{ item.title }} · 第 {{ item.submission.versionNo }} 版</text><text class="badge">{{ statusLabels[item.status] }}</text></view>
              <text class="muted">{{ item.submission.summary }}</text>
              <text class="hint">{{ names[item.submission.submittedBy] || '项目成员' }} · {{ formatTime(item.submission.submittedAt) }}</text>
              <view class="toolbar"><button class="plain" @click="openTask(item.taskId, item.submission.submissionId)">{{ item.canReview ? '打开版本并审核' : '查看版本' }}</button></view>
            </view>
            <text v-if="!reviews.length" class="hint">暂无待审核或待复核的成果。</text>
            <view v-if="selected && selected.status !== 'draft'" class="subsection"><button class="plain" @click="openTask(selected.taskId)">查看 {{ selected.title }} 的成果历史</button></view>
          </view>

          <view v-else class="panel">
            <view class="between"><text class="section-title">项目成员</text><button v-if="owner" class="plain" :disabled="busy" @click="newInvite">生成邀请码</button></view>
            <view v-if="invite" class="record between"><text selectable>{{ invite.code }} · 有效至 {{ formatTime(invite.expiresAt) }}</text><button class="plain" @click="copyInvite">复制</button></view>
            <view v-for="member in members" :key="member.uid" class="record between">
              <view><text class="task-name">{{ member.nickname }}</text><text class="hint">{{ roleLabels[member.role] }} · 已通过 {{ memberCount(member.uid, 'approved') }}</text></view>
              <view v-if="owner && member.role !== 'owner'" class="toolbar">
                <button class="plain" :disabled="busy" @click="callMember('setMemberRole', member, { role: member.role === 'admin' ? 'member' : 'admin' })">{{ member.role === 'admin' ? '撤销管理员' : '设为管理员' }}</button>
                <button class="plain" :disabled="busy" @click="confirmMember('transferProjectOwner', member, '转让组长')">转让组长</button>
                <button class="plain" :disabled="busy" @click="confirmMember('removeProjectMember', member, '移出项目')">移出项目</button>
              </view>
            </view>
            <view v-for="member in formerMembers" :key="member.uid" class="record between">
              <text>{{ member.nickname || '历史成员' }} · {{ member.status === 'removed' ? '已移出' : '已离组' }}</text>
              <button v-if="owner && member.status === 'removed'" class="plain" :disabled="busy" @click="callMember('allowMemberRejoin', member)">允许重新加入</button>
            </view>
          </view>
        </template>
      </view>
    </view>

    <view v-if="dialog" class="scrim" @click.self="close">
      <view class="dialog" role="dialog" aria-modal="true" :aria-label="dialog.title">
        <view class="between"><text class="section-title">{{ dialog.title }}</text><button class="plain" :disabled="busy" @click="close">关闭</button></view>
        <view v-if="failure" class="error" role="alert">{{ failure }}</view>
        <template v-if="dialog.kind === 'project'">
          <text class="label">项目名称</text><input class="input" v-model="dialog.name" maxlength="100" />
          <text class="label">项目目标</text><textarea class="input" v-model="dialog.goal" maxlength="4000" />
          <text class="label">项目截止时间（选填，北京时间）</text>
          <input class="input" type="text" v-model="dialog.dueAt" placeholder="YYYY-MM-DD HH:mm" />
          <template v-if="dialog.id">
            <text class="label">复核策略</text>
            <picker :range="policies" range-key="title" :value="policyIndex" @change="dialog.policy = policies[$event.detail.value].id"><view class="input">{{ policies[policyIndex].title }}</view></picker>
          </template>
          <view class="toolbar dialog-actions"><button class="plain primary" :disabled="busy" @click="saveProject">保存项目</button></view>
        </template>
        <template v-else-if="dialog.kind === 'task'">
          <text class="label">任务标题</text><input class="input" v-model="dialog.name" maxlength="200" :disabled="Boolean(dialog.id && dialog.status !== 'draft')" />
          <template v-if="dialog.plan">
            <view class="split">
              <view><text class="label">计划开始</text><input class="input" v-model="dialog.plannedStartAt" placeholder="YYYY-MM-DD HH:mm" /></view>
              <view><text class="label">截止时间</text><input class="input" v-model="dialog.dueAt" placeholder="YYYY-MM-DD HH:mm" /></view>
            </view>
            <text class="label">执行人</text>
            <picker :range="memberChoices" range-key="nickname" @change="pickAssignee"><view class="input">{{ names[dialog.assigneeUid] || '暂未分配' }}</view></picker>
            <text class="label">交付物</text><textarea class="input" v-model="dialog.deliverable" maxlength="4000" />
            <text class="label">验收要求</text><textarea class="input" v-model="dialog.acceptanceCriteria" maxlength="4000" />
            <text class="label">前置任务</text>
            <checkbox-group @change="dialog.prerequisiteIds = $event.detail.value">
              <label v-for="item in taskOptions" :key="item.taskId" class="check"><checkbox :value="item.taskId" :checked="dialog.prerequisiteIds.includes(item.taskId)" />{{ item.title }}</label>
            </checkbox-group>
          </template>
          <template v-else-if="dialog.canExtend"><text class="label">延期截止时间</text><input class="input" v-model="dialog.dueAt" placeholder="YYYY-MM-DD HH:mm" /></template>
          <text class="label">指定审核人（可多选，留空使用默认审核）</text>
          <checkbox-group @change="dialog.reviewerUids = $event.detail.value">
            <label v-for="member in reviewerChoices" :key="member.uid" class="check"><checkbox :value="member.uid" :checked="dialog.reviewerUids.includes(member.uid)" />{{ member.nickname }}</label>
          </checkbox-group>
          <view class="toolbar dialog-actions">
            <button v-if="!dialog.id" class="plain" :disabled="busy" @click="saveTask(true)">保存草稿</button>
            <button class="plain primary" :disabled="busy" @click="saveTask(false)">{{ dialog.id ? '保存任务' : '创建并发布' }}</button>
            <button v-if="owner && dialog.canExtend" class="plain" :disabled="busy" @click="openHandoff(dialog.id)">交接执行人</button>
          </view>
        </template>
        <template v-else-if="dialog.kind === 'risk'">
          <template v-if="dialog.action === 'update_review_basis' && !dialog.graphOnly">
            <text class="label">交付物</text><textarea class="input" v-model="dialog.deliverable" maxlength="4000" @input="dialog.preview = null" />
            <text class="label">验收要求</text><textarea class="input" v-model="dialog.acceptanceCriteria" maxlength="4000" @input="dialog.preview = null" />
            <text class="label">前置任务</text>
            <checkbox-group @change="updateRiskDependencies">
              <label v-for="item in taskOptions" :key="item.taskId" class="check"><checkbox :value="item.taskId" :checked="dialog.prerequisiteIds.includes(item.taskId)" />{{ item.title }}</label>
            </checkbox-group>
          </template>
          <text v-if="dialog.graphOnly" class="hint">{{ dialog.graphSummary }}</text>
          <text class="label">变更原因</text><textarea class="input" v-model="dialog.reason" maxlength="4000" @input="dialog.preview = null" />
          <view v-if="dialog.preview" class="record">
            <text class="section-title">影响范围</text>
            <text v-for="item in dialog.preview.impacts" :key="item.taskId" class="muted">{{ item.title }} · {{ statusLabels[item.fromStatus] || item.fromStatus }} → {{ statusLabels[item.toStatus] || item.toStatus }}</text>
            <text v-if="!dialog.preview.impacts.length" class="hint">没有受影响的成果状态。</text>
            <text v-if="!dialog.preview.canConfirm" class="hint">此变更须由项目组长确认。</text>
          </view>
          <view class="toolbar dialog-actions">
            <button class="plain" :disabled="busy" @click="previewRisk">预览影响</button>
            <button v-if="dialog.preview?.canConfirm" class="plain primary" :disabled="busy" @click="confirmRisk">确认变更</button>
          </view>
        </template>
        <template v-else-if="dialog.kind === 'handoff'">
          <text class="label">接手成员</text>
          <picker :range="handoffChoices" range-key="nickname" @change="dialog.assigneeUid = handoffChoices[$event.detail.value].uid"><view class="input">{{ names[dialog.assigneeUid] || '请选择' }}</view></picker>
          <view class="toolbar dialog-actions"><button class="plain primary" :disabled="busy || !dialog.assigneeUid" @click="saveHandoff">确认交接</button></view>
        </template>
      </view>
    </view>
  </view>
</template>

<script>
import PlanGraph from '@/components/plan-graph/plan-graph.vue'
import { callProject, listAll, requestId, statusLabels, roleLabels, formatTime, taskUrl } from '@/services/project.js'
import { formatDependencyError } from '@/services/task-network.mjs'

const editablePlan = ['draft', 'waiting', 'ready', 'scheduled']
const reviewStates = ['pending_review', 'recheck', 'approved']

function fieldTime(text, previous) {
  if (!text.trim()) return null
  const normalized = text.trim().replace('T', ' ')
  if (previous != null && normalized === formatTime(previous)) return previous
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(normalized)) throw new Error('时间请填写为 YYYY-MM-DD HH:mm')
  const value = Date.parse(normalized.replace(' ', 'T') + ':00+08:00')
  if (!Number.isFinite(value) || formatTime(value) !== normalized) throw new Error('请选择有效的北京时间')
  return value
}

function valuesBy(items, key, value) {
  return Object.fromEntries(items.map(item => [item[key], item[value]]))
}

export default {
  components: { PlanGraph },
  data() {
    return {
      tabs: [{ id: 'plan', title: '项目计划', icon: '◇' }, { id: 'delivery', title: '成果与审核', icon: '⇧' }, { id: 'members', title: '项目成员', icon: '≡' }],
      policies: [{ id: 'preserve', title: '一级 · 保留原通过结果' }, { id: 'automatic', title: '二级 · 受影响成果进入复核' }, { id: 'owner_confirmation', title: '三级 · 组长确认后进入复核' }],
      projects: [], project: null, tasks: [], reviews: [], members: [], formerMembers: [], progress: null, invite: null,
      tab: 'plan', selectedId: '', viewerUid: '', dialog: null, busy: false, failure: '', statusLabels, roleLabels, reviewStates
    }
  },
  computed: {
    layoutKey() {
      return this.viewerUid && this.project ? JSON.stringify([this.viewerUid, this.project.projectId]) : ''
    },
    owner() { return this.project?.role === 'owner' },
    names() { return valuesBy([...this.formerMembers, ...this.members], 'uid', 'nickname') },
    taskNames() { return valuesBy(this.tasks, 'taskId', 'title') },
    selected() { return this.tasks.find(task => task.taskId === this.selectedId) },
    following() { return this.tasks.filter(task => task.prerequisiteIds?.includes(this.selectedId)) },
    taskOptions() { return this.tasks.filter(task => task.taskId !== this.dialog?.id) },
    memberChoices() { return [{ uid: '', nickname: '暂未分配' }, ...this.members] },
    reviewerChoices() { return this.members.filter(member => member.uid !== this.dialog?.assigneeUid && ['owner', 'admin'].includes(member.role)) },
    handoffChoices() { return this.members.filter(member => member.uid !== this.selected?.assigneeUid) },
    policyIndex() { return Math.max(0, this.policies.findIndex(item => item.id === this.dialog?.policy)) }
  },
  onShow() {
    this.viewerUid = uniCloud.getCurrentUserInfo().uid || ''
    this.load()
  },
  onPullDownRefresh() { this.load().finally(() => uni.stopPullDownRefresh()) },
  methods: {
    formatTime,
    openTask(id, version) { uni.navigateTo({ url: taskUrl(id, version) }) },
    memberCount(uid, status) { return this.progress?.byAssignee?.find(item => item.uid === uid)?.counts?.[status] || 0 },
    reviewerText(task) { return (task.reviewerUids || (task.reviewerUid ? [task.reviewerUid] : [])).map(id => this.names[id] || '项目成员').join('、') || '组长或管理员，提交人回避' },
    async run(work) {
      if (this.busy) return
      this.busy = true
      this.failure = ''
      try { await work() } catch (error) {
        const conflicts = error.data?.tasks?.map(task => task.title).join('、')
        this.failure = conflicts ? error.message + '：' + conflicts : formatDependencyError(error, this.taskNames)
      } finally { this.busy = false }
    },
    async readProjects() { this.projects = await listAll('listMyProjects', { managedOnly: true }) },
    load() {
      return this.run(async () => {
        await this.readProjects()
        const next = this.projects.find(item => item.projectId === this.project?.projectId) || this.projects[0]
        if (next) await this.readProject(next.projectId)
        else { this.project = null; this.selectedId = '' }
      })
    },
    pickProject(event) {
      const target = this.projects[Number(event.detail.value)]
      if (!target) return
      return this.run(async () => {
        this.dialog = null
        await this.readProject(target.projectId)
      })
    },
    async readProject(projectId) {
      const project = await callProject('getProject', { projectId })
      if (!['owner', 'admin'].includes(project.role)) {
        this.project = null
        throw new Error('你当前没有这个项目的管理权限')
      }
      const changed = this.project?.projectId !== projectId
      if (changed) this.invite = null
      const query = { projectId }
      const [members, tasks, reviews, progress] = await Promise.all([
        listAll('listMembers', query), listAll('listProjectTasks', { ...query, includeDrafts: true }),
        listAll('listPendingReviews', query), callProject('getProjectProgress', query)
      ])
      Object.assign(this, { project, members, tasks, reviews, progress, formerMembers: [] })
      this.selectedId = tasks.some(task => task.taskId === this.selectedId) ? this.selectedId : tasks[0]?.taskId || ''
      if (project.role === 'owner') {
        try { this.formerMembers = (await listAll('listMemberHistory', query)).filter(item => item.status !== 'active') }
        catch (error) { this.failure = '成员历史：' + error.message }
      }
    },
    editProject(editing) {
      this.failure = ''
      const item = editing ? this.project : null
      this.dialog = { kind: 'project', title: item ? '项目设置' : '新建项目', id: item?.projectId,
        name: item?.name || '', goal: item?.goal || '', dueAt: item?.dueAt ? formatTime(item.dueAt) : '',
        policy: item?.recheckPolicy || 'preserve', requestId: requestId() }
    },
    close() { if (!this.busy) { this.dialog = null; this.failure = '' } },
    saveProject() {
      return this.run(async () => {
        const dialog = this.dialog
        const fields = { name: dialog.name.trim(), goal: dialog.goal.trim(), dueAt: fieldTime(dialog.dueAt, dialog.id ? this.project.dueAt : null) }
        if (!fields.name || !fields.goal) throw new Error('请填写项目名称与目标')
        let saved
        if (dialog.id) {
          saved = await callProject('updateProject', { ...fields, projectId: dialog.id })
          if ((saved.recheckPolicy || 'preserve') !== dialog.policy) {
            await callProject('setRecheckPolicy', { projectId: dialog.id, recheckPolicy: dialog.policy })
          }
        } else {
          const fingerprint = JSON.stringify(fields)
          if (dialog.lastPayload && dialog.lastPayload !== fingerprint) dialog.requestId = requestId()
          dialog.lastPayload = fingerprint
          saved = await callProject('createProject', { ...fields, requestId: dialog.requestId })
        }
        this.dialog = null
        await this.readProjects()
        await this.readProject(saved.projectId)
      })
    },
    editTask(task) {
      this.failure = ''
      this.dialog = {
        kind: 'task', title: task ? '编辑任务' : '新建任务', id: task?.taskId, name: task?.title || '',
        status: task?.status, version: task?.version, plan: !task || editablePlan.includes(task.status), canExtend: ['in_progress', 'changes_requested'].includes(task?.status),
        dueAt: task?.dueAt ? formatTime(task.dueAt) : '',
        plannedStartAt: task?.plannedStartAt ? formatTime(task.plannedStartAt) : '',
        assigneeUid: task?.assigneeUid || '', deliverable: task?.deliverable || '', acceptanceCriteria: task?.acceptanceCriteria || '',
        prerequisiteIds: [...(task?.prerequisiteIds || [])], reviewerUids: [...(task?.reviewerUids || (task?.reviewerUid ? [task.reviewerUid] : []))],
        requestId: requestId()
      }
    },
    pickAssignee(event) {
      this.dialog.assigneeUid = this.memberChoices[Number(event.detail.value)].uid
      this.dialog.reviewerUids = this.dialog.reviewerUids.filter(uid => uid !== this.dialog.assigneeUid)
    },
    saveTask(draft) {
      return this.run(async () => {
        const d = this.dialog
        const previous = this.tasks.find(task => task.taskId === d.id)
        const fields = { reviewerUids: d.reviewerUids }
        const stillDraft = draft || d.status === 'draft'
        if (d.plan) {
          const plan = {
            assigneeUid: d.assigneeUid || null, dueAt: fieldTime(d.dueAt, previous?.dueAt),
            plannedStartAt: fieldTime(d.plannedStartAt, previous?.plannedStartAt),
            deliverable: d.deliverable.trim(), acceptanceCriteria: d.acceptanceCriteria.trim(), prerequisiteIds: d.prerequisiteIds
          }
          if (!stillDraft && (!plan.assigneeUid || !plan.dueAt || !plan.deliverable || !plan.acceptanceCriteria)) {
            throw new Error('发布任务需要执行人、截止时间、交付物和验收要求')
          }
          Object.assign(fields, plan)
        } else if (d.canExtend) {
          fields.dueAt = fieldTime(d.dueAt, previous?.dueAt)
        }
        if (!d.id || d.status === 'draft') {
          fields.title = d.name.trim()
          if (!fields.title) throw new Error('请填写任务标题')
        }
        let task
        if (d.id) {
          task = await callProject('updateTaskPlan', { taskId: d.id, version: d.version, changes: fields })
        } else {
          const signature = JSON.stringify({ draft, ...fields })
          if (d.lastPayload && d.lastPayload !== signature) d.requestId = requestId()
          d.lastPayload = signature
          task = await callProject('createTask', { projectId: this.project.projectId, requestId: d.requestId, draft, ...fields })
        }
        this.selectedId = task.taskId
        this.dialog = null
        await this.readProject(this.project.projectId)
      })
    },
    publish(task) {
      this.confirmDialog('发布任务', task.title, () => this.run(async () => {
        await callProject('publishTask', { taskId: task.taskId, version: task.version })
        await this.readProject(this.project.projectId)
      }))
    },
    connect(from, to) { this.changeDependencies(from, to, true) },
    disconnect(from, to) { this.changeDependencies(from, to, false) },
    changeDependencies(from, to, adding) {
      if (this.busy) return
      this.failure = ''
      const item = this.tasks.find(task => task.taskId === to)
      if (!item || from === to) { this.failure = '任务不能依赖自身'; return }
      const old = item.prerequisiteIds || []
      if (adding && old.includes(from)) { this.failure = '这条依赖已经存在'; return }
      const prerequisiteIds = adding ? [...old, from] : old.filter(id => id !== from)
      if (reviewStates.includes(item.status)) {
        this.openRisk(item, 'update_review_basis', prerequisiteIds)
        return
      }
      return this.run(async () => {
        await callProject('updateTaskPlan', { taskId: to, version: item.version, changes: { prerequisiteIds } })
        await this.readProject(this.project.projectId)
      })
    },
    openRisk(task, action, dependencies) {
      this.failure = ''
      const existing = [...(task.prerequisiteIds || [])]
      this.dialog = { kind: 'risk', title: action === 'revoke_acceptance' ? '撤回验收' : '调整验收依据', id: task.taskId,
        action, reason: '', deliverable: task.deliverable, acceptanceCriteria: task.acceptanceCriteria,
        prerequisiteIds: dependencies ?? existing, graphOnly: Boolean(dependencies),
        graphSummary: '保存后的前置任务：' + ((dependencies || []).map(id => this.taskNames[id] || id).join('、') || '无'), preview: null }
    },
    updateRiskDependencies(event) { this.dialog.prerequisiteIds = event.detail.value; this.dialog.preview = null },
    riskPayload() {
      const d = this.dialog
      const reason = d.reason.trim()
      if (!reason) throw new Error('请填写变更原因')
      const payload = { taskId: d.id, action: d.action, reason }
      if (d.action === 'update_review_basis') payload.changes = d.graphOnly ? { prerequisiteIds: d.prerequisiteIds }
        : { deliverable: d.deliverable.trim(), acceptanceCriteria: d.acceptanceCriteria.trim(), prerequisiteIds: d.prerequisiteIds }
      return payload
    },
    previewRisk() {
      return this.run(async () => {
        this.dialog.preview = null
        this.dialog.preview = await callProject('previewReviewChange', this.riskPayload())
      })
    },
    confirmRisk() {
      return this.run(async () => {
        const { revision, confirmation } = this.dialog.preview
        try { await callProject('confirmReviewChange', { ...this.riskPayload(), revision, confirmation }) }
        catch (error) { this.dialog.preview = null; throw error }
        this.dialog = null
        await this.readProject(this.project.projectId)
      })
    },
    confirmDialog(title, content, apply) {
      uni.showModal({ title, content, success: ({ confirm }) => { if (confirm) apply() } })
    },
    newInvite() {
      this.confirmDialog('生成邀请码', '当前邀请码将失效。', () => this.run(async () => {
        this.invite = await callProject('rotateInvite', { projectId: this.project.projectId })
      }))
    },
    copyInvite() { uni.setClipboardData({ data: this.invite.code }) },
    callMember(method, member, data = {}) {
      return this.run(async () => {
        const projectId = this.project.projectId
        await callProject(method, { projectId, uid: member.uid, ...data })
        await this.readProjects()
        if (this.projects.some(item => item.projectId === projectId)) await this.readProject(projectId)
        else if (this.projects.length) await this.readProject(this.projects[0].projectId)
        else { this.project = null; this.selectedId = '' }
      })
    },
    confirmMember(method, member, title) {
      this.confirmDialog(title, title + ' · ' + member.nickname, () => this.callMember(method, member))
    },
    openHandoff(id) {
      const task = this.tasks.find(item => item.taskId === id)
      this.dialog = { kind: 'handoff', title: '交接执行人', id, version: task.version, assigneeUid: '' }
    },
    saveHandoff() {
      return this.run(async () => {
        const { id, version, assigneeUid } = this.dialog
        await callProject('handoffTask', { taskId: id, version, assigneeUid })
        this.dialog = null
        await this.readProject(this.project.projectId)
      })
    }
  }
}
</script>

<style scoped>
.workspace{min-height:100vh;background:#edf1ec;color:#172f2a;font-size:14px;font-family:"PingFang SC","Microsoft YaHei UI",sans-serif}
.masthead{height:68px;padding:0 24px;display:flex;align-items:center;gap:32px;background:#162e29;color:#f0f7f1}
.wordmark{display:flex;align-items:center;gap:10px;font-weight:750;font-size:19px;white-space:nowrap}
.brand-mark{width:35px;height:35px;display:grid;place-items:center;border-radius:10px;background:#b4e2c6;color:#173e32;font-size:18px}
.brand-en{display:block;color:#a1c8b5;font-size:9px;letter-spacing:.16em}
.project-picker{border-left:1px solid #405650;padding-left:18px;min-width:0}
.project-switch{max-width:230px;padding:6px 10px;border:1px solid #4b645b;border-radius:7px;background:#24413a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mast-actions{margin-left:auto}
.layout{display:grid;grid-template-columns:92px minmax(0,1fr);min-height:calc(100vh - 68px)}
.rail{display:flex;flex-direction:column;gap:8px;padding:18px 8px;background:#f7faf6;border-right:1px solid #dce5dd}
.rail-button{width:100%;margin:0;padding:8px 2px;background:transparent;color:#49635a;font-size:11px;line-height:1.5;border-radius:9px}
.rail-icon{display:block;font-size:19px;line-height:1.2}
.rail-button.current,.task-row.active{background:#dfede4;color:#185741}
.main{min-width:0;padding:24px}
.intro,.between,.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.intro,.between{justify-content:space-between}
.intro{margin-bottom:18px}
.heading{display:block;font-size:30px;font-weight:760;line-height:1.25;overflow-wrap:anywhere}
.muted,.hint{display:block;color:#536862;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
.muted{margin-top:5px}.hint{font-size:12px;margin:4px 0}
.metric{font-size:12px;color:#536862;padding-inline:5px;white-space:nowrap}
.metric text{font-size:20px;font-weight:720;color:#24523f}
.plain,.task-row{margin:0;font-size:12px;line-height:1.45;color:#172f2a;background:#fff;border:1px solid #dce5dd;border-radius:8px}
.plain{padding:8px 10px;font-weight:700;white-space:nowrap}
.plain.primary{background:#185c49;border-color:#185c49;color:white}
.plain.light{color:#174939}
.plain[disabled]{opacity:.54}
.plain::after,.task-row::after,.rail-button::after{border:0}
.plan,.panel{background:white;border:1px solid #dce5dd;border-radius:15px;box-shadow:0 8px 30px #24433108}
.plan{display:grid;grid-template-columns:minmax(165px,204px) minmax(260px,1fr) minmax(236px,284px);min-height:548px;overflow:hidden}
.panel{padding:18px}
.empty .plain{margin-top:12px}
.task-list,.inspector{padding:13px;min-width:0}
.section-title{font-size:15px;font-weight:740;overflow-wrap:anywhere}
.task-row{display:block;width:100%;padding:8px 7px;text-align:left;border-color:transparent;white-space:normal;overflow-wrap:anywhere}
.task-row:hover,.plain:hover{border-color:#91b6a4}
.task-name{display:block;font-size:13px;font-weight:700;overflow-wrap:anywhere}
.badge{display:inline-block;padding:2px 6px;border-radius:5px;background:#e6f2eb;color:#185c49;font-size:11px}
.facts{display:grid;grid-template-columns:70px 1fr;gap:8px;margin:13px 0;font-size:12px;overflow-wrap:anywhere}
.facts>text:nth-child(odd){color:#536862}
.subsection{border-top:1px solid #dce5dd;padding-top:10px;margin-top:11px}
.task-actions{margin-top:12px}
.record{border:1px solid #dce5dd;border-radius:10px;padding:11px;margin-top:9px}
.record .toolbar{margin-top:6px}
.scrim{position:fixed;inset:0;z-index:30;display:grid;place-items:center;padding:12px;background:#142c24a0}
.dialog{width:min(560px,100%);max-height:88vh;overflow:auto;padding:19px;background:white;border:1px solid #dce5dd;box-shadow:0 14px 60px #10291f55;border-radius:14px;box-sizing:border-box}
.dialog .section-title{font-size:18px}
.dialog-actions{justify-content:flex-end;margin-top:14px}
.label{display:block;margin:10px 0 4px;font-size:12px;color:#2f4a40}
.input{display:block;width:100%;min-height:37px;background:#f9fbf8;border:1px solid #ceddd2;border-radius:7px;color:#172f2a;padding:8px;box-sizing:border-box;font-size:14px}
textarea.input{height:60px}
.split{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.check{display:inline-flex;align-items:center;gap:3px;margin:4px 10px 4px 0;font-size:12px}
.error{white-space:pre-wrap;overflow-wrap:anywhere;color:#913c19;background:#fff2e8;border-radius:7px;padding:8px;margin:8px 0}
@media(max-width:1120px){.plan{grid-template-columns:minmax(165px,1fr) minmax(230px,1.6fr)}.plan>:nth-child(2){grid-column:1/-1;grid-row:1;border-inline:0;border-bottom:1px solid #dce5dd}.task-list{border-right:1px solid #dce5dd}.main{padding:18px 13px}}
@media(max-width:690px){.masthead{padding:0 10px;gap:7px}.project-picker{padding-left:7px}.project-switch{max-width:105px}.layout{display:block}.rail{flex-direction:row;padding:5px 8px}.rail-button{width:auto;padding:7px 8px}.rail-icon{display:inline;margin-right:5px}.plan{grid-template-columns:1fr 1.35fr}.main{padding:11px 8px}.heading{font-size:23px}.task-list,.inspector{padding:8px}.split{grid-template-columns:1fr}}
</style>
