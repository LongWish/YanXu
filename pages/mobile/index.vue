<template>
  <view class="work"><view class="frame narrow">
    <view class="top">
      <view><text class="brand">研序</text><text class="heading">个人工作台</text></view>
      <button class="btn" @click="load" :disabled="loading">刷新</button>
    </view>
    <view v-if="error" class="notice">{{ error }}</view>
    <view class="tabs">
      <button v-for="tab in tabs" :key="tab" class="btn" :class="{selected: selected === tab}" :disabled="loading" @click="setTab(tab)">{{ tab }}</button>
    </view>
    <view v-if="selected === '我的任务'" class="panel">
      <text class="section">我的任务</text>
      <view class="actions filters">
        <button v-for="view in views" :key="view.id" class="btn" :class="{selected: query.view === view.id}" :disabled="loading" @click="filter('view', view.id)">{{ view.label }}</button>
      </view>
      <view class="pair">
        <picker mode="selector" :range="projectChoices" range-key="name" :disabled="loading" @change="filter('projectId', projectChoices[$event.detail.value].projectId)"><view class="select">{{ currentProject }}</view></picker>
        <picker mode="date" :value="query.date" :disabled="loading" @change="filter('date', $event.detail.value)"><view class="select">{{ query.date || '筛选日期' }}</view></picker>
      </view>
      <view class="actions" v-if="query.date"><button class="btn" :disabled="loading" @click="filter('date', '')">清除日期</button></view>
      <text v-if="loading" class="meta">正在读取任务…</text>
      <text v-else-if="!error && !tasks.length" class="meta">当前筛选下没有任务</text>
      <view class="stack">
        <button v-for="task in tasks" :key="task.taskId" class="entry task-entry" :class="[task.status, {late: task.overdue}]" @click="openTask(task.taskId)">
          <text class="task-mark" aria-hidden="true">{{ task.overdue ? '!' : task.status === 'approved' ? '✓' : '○' }}</text>
          <view class="task-copy">
            <view class="row"><text class="entry-title">{{ task.title }}</text><text class="pill" :class="[task.status, {late: task.overdue}]">{{ statusLabels[task.status] }}{{ task.overdue ? ' · 逾期' : '' }}</text></view>
            <text class="meta">{{ task.projectName }} · {{ formatTime(task.dueAt) }}</text>
          </view>
        </button>
      </view>
    </view>
    <view v-else-if="selected === '我的项目'" class="panel">
      <text class="section">加入项目</text>
      <input class="field" v-model="code" maxlength="128" placeholder="输入组长发来的邀请码" />
      <view class="actions"><button class="btn primary" :disabled="loading || !code.trim()" @click="join">加入项目</button></view>
      <text class="section">我的项目</text>
      <text class="meta" v-if="!projectList.length && !loading && !error">你还没有加入项目</text>
      <view v-for="project in projectList" :key="project.projectId" class="stack">
        <button class="entry" :disabled="loading" @click="showProject(project.projectId)">
          <view class="row"><text class="entry-title">{{ project.name }}</text><text class="pill">{{ roleLabels[project.role] }}</text></view>
          <text class="meta">{{ project.goal }} · {{ project.dueAt ? formatTime(project.dueAt) : '未设置截止时间' }}</text>
        </button>
        <view v-if="projectDetail?.projectId === project.projectId" class="panel">
          <view class="row">
            <text class="section">项目分工 · {{ projectDetail.progress.approved }}/{{ projectDetail.progress.total }}</text>
            <button v-if="projectDetail.tasks.length" class="btn" @click="showProjectNetwork = !showProjectNetwork">
              {{ showProjectNetwork ? '任务列表' : '工作网络图' }}
            </button>
          </view>
          <view class="member-summary">
            <avatar-stack :members="projectDetail.memberList" :max="6" :size="30" />
            <text class="meta">{{ projectDetail.memberList.length }} 位成员</text>
          </view>
          <task-network v-if="showProjectNetwork" :tasks="projectDetail.tasks" :names="projectDetail.names" :avatars="projectDetail.avatars" @select-task="openTask" />
          <view v-for="task in showProjectNetwork ? [] : projectDetail.tasks" :key="task.taskId">
            <button class="entry person-entry" @click="openTask(task.taskId)">
              <member-avatar :src="projectDetail.avatars[task.assigneeUid]" :name="projectDetail.names[task.assigneeUid]" :size="30" :role="projectDetail.roles[task.assigneeUid]" />
              <view class="task-copy">
                <text class="entry-title">{{ task.title }}</text>
                <text class="meta">{{ projectDetail.names[task.assigneeUid] || '成员' }} · {{ statusLabels[task.status] }}</text>
              </view>
            </button>
          </view>
          <text v-if="!projectDetail.tasks.length" class="meta">项目还没有任务</text>
          <view v-if="project.role !== 'owner'" class="actions"><button class="btn" :disabled="loading" @click="leave(project)">退出项目</button></view>
        </view>
      </view>
    </view>
    <view v-else class="panel">
      <text class="section">站内消息</text>
      <text v-if="loading" class="meta">正在读取消息…</text>
      <text v-else-if="!error && !messages.length" class="meta">暂无消息</text>
      <view class="stack">
        <button v-for="message in messages" :key="message.notificationId" class="entry" :disabled="loading" @click="openMessage(message)">
          <view class="row"><text class="entry-title">{{ messageLabels[message.type] || '任务动态' }}</text><text v-if="!message.readAt" class="pill">未读</text></view>
          <text v-if="message.projectName || message.taskTitle" class="meta">{{ [message.projectName, message.taskTitle].filter(Boolean).join(' · ') }}</text>
          <text class="meta">{{ formatTime(message.createdAt) }}</text>
        </button>
      </view>
    </view>
  </view></view>
</template>

<script>
import { callProject, listAll, statusLabels, roleLabels, formatTime, taskUrl, memberDirectory, notificationLabels } from '@/services/project.js'

import TaskNetwork from '@/components/task-network/task-network.vue'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import AvatarStack from '@/components/member-avatar/avatar-stack.vue'

export default {
  components: { TaskNetwork, MemberAvatar, AvatarStack },
  data() {
    return {
      showProjectNetwork: false, selected: '我的任务', tabs: ['我的任务', '我的项目', '消息'],
      views: [{ id: 'todo', label: '待办' }, { id: 'today', label: '今日到期' }, { id: 'overdue', label: '逾期' }, { id: 'pending_review', label: '待审核' }],
      query: { view: 'todo', date: '', projectId: '' }, tasks: [], projectList: [], messages: [], projectDetail: null,
      statusLabels, roleLabels, error: '', loading: false, code: '',
      messageLabels: notificationLabels,
    }
  },
  computed: {
    projectChoices() { return [{ projectId: '', name: '全部项目' }, ...this.projectList] },
    currentProject() { return this.projectChoices.find(project => project.projectId === this.query.projectId)?.name || '全部项目' }
  },
  onShow() { this.load() },
  onPullDownRefresh() { this.load().finally(() => uni.stopPullDownRefresh()) },
  methods: {
    formatTime,
    async run(job) {
      if (this.loading) return
      this.loading = true
      this.error = ''
      try { await job() } catch (error) { this.error = error.message } finally { this.loading = false }
    },
    load() {
      return this.run(async () => {
        if (this.selected === '消息') {
          this.messages = await listAll('listMyNotifications')
          return
        }
        this.projectList = await listAll('listMyProjects')
        if (this.selected === '我的任务') {
          const { view, date, projectId } = this.query
          if (projectId && !this.projectList.some(project => project.projectId === projectId)) this.query.projectId = ''
          this.tasks = await listAll('listMyTasks', { view, ...(date && { date }), ...(this.query.projectId && { projectId: this.query.projectId }) })
        } else if (this.projectDetail) {
          await this.readProject(this.projectDetail.projectId)
        }
      })
    },
    setTab(tab) { this.selected = tab; this.load() },
    filter(key, value) { this.query[key] = value; this.tasks = []; this.load() },
    join() {
      return this.run(async () => {
        const result = await callProject('joinProject', { code: this.code.trim() })
        this.code = ''
        this.projectList = await listAll('listMyProjects')
        await this.readProject(result.projectId)
        uni.showToast({ title: result.alreadyMember ? '你已加入该项目' : '已加入项目', icon: 'none' })
      })
    },
    showProject(projectId) {
      this.showProjectNetwork = false
      if (this.projectDetail?.projectId === projectId) { this.projectDetail = null; return }
      return this.run(() => this.readProject(projectId))
    },
    async readProject(projectId) {
      const [tasks, members, progress] = await Promise.all([
        listAll('listProjectTasks', { projectId }),
        listAll('listMembers', { projectId }),
        callProject('getProjectProgress', { projectId })
      ])
      const { names, avatars, byUid } = memberDirectory(members)
      const roles = Object.fromEntries(members.map(member => [member.uid, member.role]))
      this.projectDetail = {
        projectId, tasks, progress, names, avatars, roles,
        memberList: members.map(member => ({ uid: member.uid, nickname: member.nickname, avatar: member.avatar, role: member.role }))
      }
    },
    leave(project) {
      uni.showModal({ title: '退出项目', content: project.name, success: ({ confirm }) => {
        if (!confirm) return
        this.run(async () => {
          await callProject('leaveProject', { projectId: project.projectId })
          this.projectDetail = null
          if (this.query.projectId === project.projectId) this.query.projectId = ''
          this.projectList = await listAll('listMyProjects')
        })
      } })
    },
    openTask(taskId, submissionId) { uni.navigateTo({ url: taskUrl(taskId, submissionId) }) },
    async openMessage(message) {
      if (!message.readAt) await this.run(async () => { message.readAt = (await callProject('markRead', { notificationId: message.notificationId })).readAt })
      this.openTask(message.taskId, message.submissionId)
    }
  }
}
</script>

<style scoped lang="scss">
@import '../workspace.scss';

.member-summary { display: flex; align-items: center; gap: 10px; margin: 6px 0 12px; }
.member-summary .meta { margin-top: 0; }
.person-entry { display: flex; align-items: center; gap: 12px; }
.person-entry .task-copy { flex: 1; min-width: 0; }
</style>
