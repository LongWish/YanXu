<template>
  <view class="work"><view class="frame">
    <view class="top">
      <view><text class="brand">研序</text><text class="heading">项目管理</text></view>
      <view class="actions"><button class="btn" :disabled="busy" @click="load">刷新</button><button class="btn primary" :disabled="busy" @click="editProject(null)">新建项目</button></view>
    </view>
    <view v-if="error" class="notice">{{ error }}</view>
    <view class="manage">
      <view class="panel">
        <text class="section">可管理项目</text>
        <text v-if="busy && !projects.length" class="meta">正在读取项目…</text>
        <text v-else-if="!projects.length && !error" class="meta">还没有可管理的项目</text>
        <view class="stack">
          <button v-for="item in projects" :key="item.projectId" class="entry" :class="{selected: project?.projectId === item.projectId}" :disabled="busy" @click="selectProject(item.projectId)">
            <view class="row"><text class="entry-title">{{ item.name }}</text><text class="pill">{{ roleLabels[item.role] }}</text></view>
            <text class="meta">截止 {{ formatTime(item.dueAt) }}</text>
          </button>
        </view>
      </view>

      <view>
        <view v-if="form" class="panel">
          <text class="section">{{ form.projectId ? '编辑项目' : '新建项目' }}</text>
          <text class="label">项目名称</text><input class="field" v-model="form.name" maxlength="100" placeholder="输入项目名称" />
          <text class="label">项目目标</text><textarea class="field" v-model="form.goal" maxlength="4000" placeholder="说明这个项目要完成什么" />
          <text class="label">总截止时间（北京时间）</text>
          <view class="pair">
            <picker mode="date" :value="form.date" @change="form.date = $event.detail.value"><view class="select">{{ form.date }}</view></picker>
            <picker mode="time" :value="form.time" @change="form.time = $event.detail.value"><view class="select">{{ form.time }}</view></picker>
          </view>
          <view class="actions">
            <button class="btn primary" :disabled="busy || !form.name.trim() || !form.goal.trim()" @click="saveProject">保存项目</button>
            <button class="btn" :disabled="busy" @click="form = null">取消</button>
          </view>
        </view>

        <template v-if="project">
          <view class="panel">
            <view class="row"><text class="section">{{ project.name }}</text><text class="pill">{{ roleLabels[project.role] }}</text></view>
            <text class="meta">{{ project.goal }}</text>
            <text class="meta">总截止 {{ formatTime(project.dueAt) }}</text>
            <text class="label">复核策略</text>
            <picker v-if="project.role === 'owner'" :disabled="busy" :range="recheckPolicies" range-key="label" :value="policyIndex" @change="setPolicy($event.detail.value)">
              <view class="select">{{ recheckPolicies[policyIndex].label }}</view>
            </picker>
            <text class="meta" v-else>{{ recheckPolicies[policyIndex].label }}</text>
            <view v-if="project.role === 'owner'" class="actions">
              <button class="btn" :disabled="busy" @click="editProject(project)">编辑项目</button>
              <button class="btn" :disabled="busy" @click="newInvite">生成新邀请码</button>
            </view>
            <view v-if="invite">
              <text class="meta" selectable>{{ invite.code }} · 有效至 {{ formatTime(invite.expiresAt) }}</text>
              <view class="actions"><button class="btn" @click="copyInvite">复制邀请码</button></view>
            </view>
          </view>

          <view class="panel overview-panel" v-if="progress">
            <text class="section">进度概览</text>
            <view class="pair"><view class="metric-card"><text class="metric">{{ progress.approved }}/{{ progress.total }}</text><text class="meta">通过任务</text></view><view class="metric-card"><text class="metric">{{ progress.overdue }}</text><text class="meta">逾期任务</text></view></view>
          </view>

          <view class="panel">
            <text class="section">成员与分工</text>
            <view v-for="member in members" :key="member.uid" class="row member-row">
              <view><text class="entry-title">{{ member.nickname }}</text><text class="meta">{{ roleLabels[member.role] }} · 已通过 {{ assignees[member.uid]?.counts.approved || 0 }}/{{ totalFor(member.uid) }}</text></view>
              <button v-if="project.role === 'owner' && member.role !== 'owner'" class="btn" :disabled="busy" @click="changeRole(member)">{{ member.role === 'admin' ? '撤销管理员' : '设为管理员' }}</button>
            </view>
          </view>

          <view class="panel">
            <view class="row"><text class="section">项目任务</text><button class="btn primary" :disabled="busy" @click="editTask">{{ taskForm ? '收起' : '派发任务' }}</button></view>
            <template v-if="taskForm">
              <text class="label">任务标题</text><input class="field" v-model="taskForm.title" maxlength="200" placeholder="输入任务标题" />
              <text class="label">负责人</text>
              <picker :range="members" range-key="nickname" @change="taskForm.assigneeUid = members[$event.detail.value].uid"><view class="select">{{ names[taskForm.assigneeUid] || '选择负责人' }}</view></picker>
              <text class="label">截止时间（北京时间）</text>
              <view class="pair">
                <picker mode="date" :value="taskForm.date" @change="taskForm.date = $event.detail.value"><view class="select">{{ taskForm.date }}</view></picker>
                <picker mode="time" :value="taskForm.time" @change="taskForm.time = $event.detail.value"><view class="select">{{ taskForm.time }}</view></picker>
              </view>
              <text class="label">交付物</text><textarea class="field" v-model="taskForm.deliverable" maxlength="4000" />
              <text class="label">验收要求</text><textarea class="field" v-model="taskForm.acceptanceCriteria" maxlength="4000" />
              <text v-if="tasks.length" class="label">前置任务</text>
              <checkbox-group @change="taskForm.prerequisiteIds = $event.detail.value">
                <label v-for="task in tasks" :key="task.taskId" class="row"><text>{{ task.title }}</text><checkbox :value="task.taskId" :checked="taskForm.prerequisiteIds.includes(task.taskId)" /></label>
              </checkbox-group>
              <view class="actions"><button class="btn primary" :disabled="busy || !taskForm.title.trim() || !taskForm.assigneeUid || !taskForm.deliverable.trim() || !taskForm.acceptanceCriteria.trim()" @click="saveTask">确认派发</button></view>
            </template>
            <view class="actions filters" v-if="tasks.length">
              <button class="btn" :class="{selected: taskView === 'network'}" @click="taskView = 'network'">工作网络图</button>
              <button class="btn" :class="{selected: taskView === 'list'}" @click="taskView = 'list'">任务列表</button>
            </view>
            <view v-if="taskView === 'network'">
              <text v-if="dependencyDraft" class="meta">依赖预览 · 尚未保存</text>
              <task-network :tasks="networkTasks" :names="names" :selected-id="selectedTaskId" editable @select-task="selectNetworkTask" />
              <view v-if="selectedTask" class="panel dependency-panel">
                <view class="row">
                  <text class="section">{{ selectedTask.title }}</text>
                  <button class="btn" @click="openTask(selectedTask.taskId)">查看任务</button>
                </view>
                <text v-if="selectedTask.blockingTaskIds?.length" class="meta">
                  等待通过：{{ selectedTask.blockingTaskIds.map(id => taskNames[id] || '前置任务').join('、') }}
                </text>
                <view v-if="dependencyDraft">
                  <text class="label">选择前置任务</text>
                  <checkbox-group @change="dependencyDraft.ids = $event.detail.value">
                    <label v-for="candidate in dependencyCandidates" :key="candidate.taskId" class="row dependency-choice">
                      <text>{{ candidate.title }}</text>
                      <checkbox :value="candidate.taskId" :checked="dependencyDraft.ids.includes(candidate.taskId)" :disabled="busy" color="#356746" />
                    </label>
                  </checkbox-group>
                  <text v-if="dependencyError" class="notice dependency-error">{{ dependencyError }}</text>
                  <view class="actions">
                    <button class="btn primary" :disabled="busy" @click="saveDependencies">保存依赖</button>
                    <button class="btn" :disabled="busy" @click="cancelDependencies">取消</button>
                  </view>
                </view>
                <view v-else-if="canEditDependencies" class="actions">
                  <button class="btn" :disabled="busy" @click="editDependencies">编辑依赖</button>
                </view>
                <text v-else class="meta">任务已开始，依赖已锁定</text>
              </view>
            </view>
            <text v-else-if="!tasks.length" class="meta">这个项目还没有任务</text>
            <view v-else class="stack">
              <button v-for="task in tasks" :key="task.taskId" class="entry task-entry" :class="[task.status, {late: task.overdue}]" @click="openTask(task.taskId)">
                <text class="task-mark" aria-hidden="true">{{ task.overdue ? '!' : task.status === 'approved' ? '✓' : '○' }}</text>
                <view class="task-copy">
                  <view class="row"><text class="entry-title">{{ task.title }}</text><text class="pill" :class="[task.status, {late: task.overdue}]">{{ statusLabels[task.status] }}{{ task.overdue ? ' · 逾期' : '' }}</text></view>
                  <text class="meta">{{ names[task.assigneeUid] || '项目成员' }} · {{ formatTime(task.dueAt) }}</text>
                  <text class="meta" v-if="task.prerequisiteIds.length">前置：{{ task.prerequisiteIds.map(id => taskNames[id] || '前置任务').join('、') }}</text>
                </view>
              </button>
            </view>
          </view>

          <view class="panel">
            <text class="section">待审与复核 · {{ reviews.length }}</text>
            <text v-if="!reviews.length" class="meta">暂无待审成果</text>
            <view class="stack">
              <button v-for="task in reviews" :key="task.taskId" class="entry" @click="openTask(task.taskId)">
                <text class="entry-title">{{ task.title }} · 第 {{ task.submission.versionNo }} 版 · {{ statusLabels[task.status] }}</text>
                <text class="meta">{{ names[task.submission.submittedBy] || '项目成员' }} · {{ formatTime(task.submission.submittedAt) }}</text>
              </button>
            </view>
          </view>
        </template>
      </view>
    </view>
  </view></view>
</template>

<script>
import { callProject, listAll, statusLabels, roleLabels, dateParts, formatTime, deadline, requestId, taskUrl } from '@/services/project.js'

import TaskNetwork from '@/components/task-network/task-network.vue'
import { formatDependencyError, withPrerequisites } from '@/services/task-network.mjs'

const recheckPolicies = [
  { id: 'preserve', label: '一级 · 保留通过' },
  { id: 'automatic', label: '二级 · 自动复核' },
  { id: 'owner_confirmation', label: '三级 · 组长确认' }
]

export default {
  components: { TaskNetwork },
  data() {
    return {
      projects: [], project: null, members: [], tasks: [], reviews: [], progress: null, invite: null, recheckPolicies,
      taskView: 'network', selectedTaskId: '', dependencyDraft: null, dependencyError: '',
      form: null, createAttempt: null, taskForm: null, taskCreateAttempt: null, busy: false, error: '', statusLabels, roleLabels
    }
  },
  computed: {
    policyIndex() { return Math.max(0, recheckPolicies.findIndex(policy => policy.id === this.project?.recheckPolicy)) },
    names() { return Object.fromEntries(this.members.map(member => [member.uid, member.nickname])) },
    taskNames() { return Object.fromEntries(this.tasks.map(task => [task.taskId, task.title])) },
    selectedTask() { return this.tasks.find(task => task.taskId === this.selectedTaskId) },
    canEditDependencies() { return ['ready', 'waiting', 'scheduled'].includes(this.selectedTask?.status) },
    dependencyCandidates() { return this.tasks.filter(task => task.taskId !== this.selectedTaskId) },
    networkTasks() {
      return this.dependencyDraft
        ? withPrerequisites(this.tasks, this.selectedTaskId, this.dependencyDraft.ids)
        : this.tasks
    },
    assignees() { return Object.fromEntries((this.progress?.byAssignee || []).map(member => [member.uid, member])) }
  },
  onShow() { this.load() },
  onPullDownRefresh() { this.load().finally(() => uni.stopPullDownRefresh()) },
  methods: {
    formatTime,
    setPolicy(index) {
      const recheckPolicy = recheckPolicies[index].id
      if (recheckPolicy === (this.project.recheckPolicy ?? 'preserve')) return
      return this.run(async () => {
        this.project = await callProject('setRecheckPolicy', { projectId: this.project.projectId, recheckPolicy })
        uni.showToast({ title: '复核策略已保存', icon: 'success' })
      })
    },
    selectNetworkTask(taskId) {
      if (!this.dependencyDraft && !this.busy) this.selectedTaskId = taskId
    },
    editDependencies() {
      if (!this.canEditDependencies) return
      this.dependencyError = ''
      this.dependencyDraft = {
        version: this.selectedTask.version,
        ids: [...this.selectedTask.prerequisiteIds]
      }
    },
    cancelDependencies() { this.dependencyDraft = null; this.dependencyError = '' },
    saveDependencies() {
      return this.run(async () => {
        const { version, ids } = this.dependencyDraft
        const taskId = this.selectedTaskId
        const projectId = this.project.projectId
        this.dependencyError = ''
        try {
          await callProject('updateTaskPlan', { taskId, version, changes: { prerequisiteIds: ids } })
        } catch (error) {
          if (['VERSION_CONFLICT', 'TASK_LOCKED'].includes(error.code)) {
            try { await this.readProject(projectId) } catch (_) { /* Keep the original error. */ }
          }
          this.dependencyError = formatDependencyError(error, this.taskNames)
          return
        }
        this.cancelDependencies()
        await this.readProject(projectId)
        uni.showToast({ title: '依赖已保存', icon: 'success' })
      })
    },
    async run(job) {
      if (this.busy) return
      this.busy = true
      this.error = ''
      try { await job() } catch (error) {
        const tasks = error.data?.tasks?.map(task => task.title)
        this.error = tasks?.length ? error.message + '：' + tasks.join('、') : error.message
      } finally { this.busy = false }
    },
    load() {
      return this.run(async () => {
        await this.readProjects()
        const next = this.projects.find(item => item.projectId === this.project?.projectId) || this.projects[0]
        if (next) await this.readProject(next.projectId)
        else this.project = null
      })
    },
    async readProjects() { this.projects = await listAll('listMyProjects', { managedOnly: true }) },
    selectProject(projectId) {
      return this.run(async () => {
        this.form = null
        this.taskForm = null
        this.taskCreateAttempt = null
        await this.readProject(projectId)
      })
    },
    async readProject(projectId) {
      if (this.project?.projectId !== projectId) {
        this.invite = null
        this.taskForm = null
        this.taskCreateAttempt = null
        this.project = null
        this.selectedTaskId = ''
        this.cancelDependencies()
      }
      const project = await callProject('getProject', { projectId })
      if (!['owner', 'admin'].includes(project.role)) {
        this.project = null
        throw new Error('你当前没有这个项目的管理权限')
      }
      const [members, tasks, reviews, progress] = await Promise.all([
        listAll('listMembers', { projectId }), listAll('listProjectTasks', { projectId }),
        listAll('listPendingReviews', { projectId }), callProject('getProjectProgress', { projectId })
      ])
      Object.assign(this, { project, members, tasks, reviews, progress })
    },
    editProject(project) {
      this.form = project ? { ...project, ...dateParts(project.dueAt) } : { name: '', goal: '', ...dateParts(Date.now() + 86400000) }
      this.createAttempt = null
    },
    saveProject() {
      return this.run(async () => {
        const { projectId, name, goal } = this.form
        const clock = projectId ? dateParts(this.form.dueAt) : null
        const dueAt = clock?.date === this.form.date && clock?.time === this.form.time ? this.form.dueAt : deadline(this.form)
        const fields = { name: name.trim(), goal: goal.trim(), dueAt }
        if (!projectId) {
          const signature = JSON.stringify(fields)
          if (signature !== this.createAttempt?.signature) this.createAttempt = { signature, id: requestId() }
          fields.requestId = this.createAttempt.id
        }
        const saved = await callProject(projectId ? 'updateProject' : 'createProject', projectId ? { projectId, ...fields } : fields)
        this.form = null
        await this.readProjects()
        await this.readProject(saved.projectId)
      })
    },
    newInvite() {
      uni.showModal({ title: '生成新邀请码', content: '生成后旧邀请码会立即失效。', success: ({ confirm }) => {
        if (confirm) this.run(async () => { this.invite = await callProject('rotateInvite', { projectId: this.project.projectId }) })
      } })
    },
    copyInvite() { uni.setClipboardData({ data: this.invite.code }) },
    changeRole(member) {
      return this.run(async () => {
        await callProject('setMemberRole', { projectId: this.project.projectId, uid: member.uid, role: member.role === 'admin' ? 'member' : 'admin' })
        await this.readProject(this.project.projectId)
      })
    },
    totalFor(uid) { return Object.values(this.assignees[uid]?.counts || {}).reduce((sum, count) => sum + count, 0) },
    editTask() {
      this.taskCreateAttempt = null
      this.taskForm = this.taskForm ? null : { title: '', assigneeUid: '', deliverable: '', acceptanceCriteria: '', prerequisiteIds: [], ...dateParts(this.project.dueAt) }
    },
    saveTask() {
      return this.run(async () => {
        const { date, time, ...fields } = this.taskForm
        const input = { projectId: this.project.projectId, ...fields, dueAt: deadline({ date, time }) }
        const signature = JSON.stringify({ ...input, prerequisiteIds: [...input.prerequisiteIds].sort() })
        if (this.taskCreateAttempt?.signature !== signature) this.taskCreateAttempt = { signature, id: requestId() }
        await callProject('createTask', { ...input, requestId: this.taskCreateAttempt.id })
        this.taskCreateAttempt = null
        this.taskForm = null
        await this.readProject(this.project.projectId)
      })
    },
    openTask(id) { uni.navigateTo({ url: taskUrl(id) }) }
  }
}
</script>

<style scoped lang="scss">
@import '../workspace.scss';

.overview-panel { background: $paper; background-image: linear-gradient(140deg, $mint, $paper 72%); }
.dependency-panel .section { max-width: 100%; }
.dependency-choice { padding: 8px 0; border-bottom: 1px solid $edge; }
.dependency-choice > text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dependency-error { display: block; margin: 10px 0; }
</style>
