<template>
  <section class="personal">
    <header class="personal-heading">
      <div><h1>个人工作台</h1><p class="muted">{{ actor }} · {{ projects.length }} 个项目</p></div>
    </header>
    <nav class="personal-nav" aria-label="个人工作台">
      <button v-for="item in pages" :key="item.id" class="wb-control is-quiet" :aria-current="page === item.id ? 'page' : null" @click="page = item.id">
        {{ item.label }}<span v-if="item.id === 'messages' && unreadCount"> {{ unreadCount }}</span>
      </button>
    </nav>
    <p v-if="page === 'tasks' && error" class="desk-error" role="alert">{{ error }}</p>
    <p v-if="page === 'messages' && messageError" class="desk-error" role="alert">{{ messageError }}</p>
    <template v-if="page === 'tasks'">
      <div class="personal-views" aria-label="任务筛选">
        <button v-for="item in filters.filter(option => option.id !== 'review' || canReviewProjects)" :key="item.id"
          class="wb-control" :aria-pressed="view === item.id" @click="selectView(item.id)">{{ item.label }}
          <span v-if="item.id !== 'completed' || completedReady" class="view-count">{{ buckets[item.id].length }}</span>
        </button>
      </div>
      <div class="personal-filters">
        <component :is="'input'" id="personal-task-search" ref="taskSearch" class="wb-input" type="text" :value="search"
          placeholder="搜索我的任务" aria-label="搜索个人任务" @input="search = $event.target.value" />
        <div class="personal-filter"><span>所属项目</span>
          <workbench-select v-model="index" :options="choices" label-key="name" label="所属项目" />
        </div>
        <div class="personal-filter">
          <label for="personal-due-date">截止日期</label>
          <workbench-date v-model="date" input-id="personal-due-date" label="截止日期" compact />
        </div>
        <button v-if="date || search || index" class="text-button" @click="date = ''; search = ''; index = 0">清除筛选</button>
      </div>
      <div class="personal-layout">
        <section class="personal-group">
          <h2>{{ filters.find(item => item.id === view).label }} <span>{{ rows.length }} 项</span></h2>
          <button class="personal-row personal-task-row" v-for="task in rows" :key="task.taskId" :aria-current="taskId === task.taskId ? 'true' : 'false'" @click="inspect(task.taskId)">
            <span class="personal-row-title"><strong>{{ task.title }}</strong><small>{{ task.projectName }} · {{ task.dueAt ? (task.overdue ? '已逾期 · ' : '') + formatTime(task.dueAt) : '未定截止' }}</small></span>
            <span class="personal-row-status"><span class="tag" :class="task.status">{{ statusLabels[task.status] }}</span><small v-if="taskNote(task)">{{ taskNote(task) }}</small></span>
            <span class="personal-row-action">{{ action(task) }} →</span>
          </button>
          <p v-if="!rows.length" class="empty">{{ (loading || (view === 'completed' && completedLoading)) ? '正在读取…' : '没有符合条件的任务。' }}</p>
        </section>
        <aside class="personal-details personal-task-details" aria-label="当前任务">
          <task-detail v-if="taskId" :key="taskId" :id="taskId" :uid="uid" :revision="revision" embedded personal
            @open="inspect" @full="(id, version) => $emit('detail', id, version)" @changed="taskChanged" />
          <template v-else><h2>任务详情</h2><p class="muted small">选择一项任务，查看交付要求、成果和下一步操作。</p></template>
        </aside>
      </div>
    </template>

    <personal-projects v-else-if="page === 'projects'" ref="personalProjects" :projects="projects" :project-id="projectId" :busy="busy"
      @joined="joinedProject" @left="leftProject" @open-project="openProject" @filter-tasks="filterProject"
      @completion="(id, completed) => $emit('completion', id, completed)" @invite="$emit('invite', $event)" />

    <div v-else class="personal-layout personal-message-layout">
      <section class="personal-group" aria-label="站内消息列表">
        <h2>消息 <span>{{ visibleMessages.length }} 条</span><button class="wb-control is-quiet" :aria-pressed="unreadOnly" @click="unreadOnly = !unreadOnly">只看未读</button></h2>
        <button v-for="item in visibleMessages" :key="item.notificationId" class="personal-row" :class="{ 'message-unread': !item.readAt }"
          :aria-current="activeMessage?.notificationId === item.notificationId ? 'true' : 'false'" @click="openMessage(item)">
          <span class="personal-row-title"><strong>{{ notificationLabels[item.type] || '任务动态' }}</strong><small>{{ item.projectName }}{{ item.taskTitle ? ' · ' + item.taskTitle : '' }}</small></span>
          <small>{{ formatTime(item.createdAt) }}</small>
          <span class="personal-row-action">{{ item.readAt ? '查看' : '未读' }} →</span>
        </button>
        <p v-if="!visibleMessages.length" class="empty">{{ loadingMessages ? '正在读取…' : '暂无消息。' }}</p>
      </section>
      <aside class="personal-details personal-task-details" aria-label="消息详情">
        <template v-if="activeMessage">
          <task-detail v-if="messageTaskId" :key="messageTaskId" :id="messageTaskId" :uid="uid" :revision="revision"
            :requested-version="messageTaskId === activeMessage.taskId ? activeMessage.submissionId : ''"
            embedded personal @open="messageTaskId = $event" @full="(id, version) => $emit('detail', id, version)" @changed="taskChanged" />
          <template v-else><h2>{{ notificationLabels[activeMessage.type] || '任务动态' }}</h2><p class="muted small">{{ activeMessage.projectName }} · {{ formatTime(activeMessage.createdAt) }}</p></template>
        </template>
        <template v-else><h2>消息详情</h2><p class="muted small">选择一条消息，查看对应的任务或成果版本。</p></template>
      </aside>
    </div>
  </section>
</template>

<script>
import WorkbenchSelect from '@/components/workbench-select/workbench-select.vue'
import WorkbenchDate from '@/components/workbench-date/workbench-date.vue'
import TaskDetail from '@/components/task-detail/task-detail.vue'
import PersonalProjects from './personal-projects.vue'
import { callProject, listAll, dateParts, formatTime, notificationLabels, statusLabels } from '@/services/project.js'

export default {
  components: { WorkbenchSelect, WorkbenchDate, TaskDetail, PersonalProjects },
  props: { projects: { type: Array, required: true }, actor: String, uid: { type: String, required: true }, projectId: String, busy: Boolean, revision: Number },
  emits: ['joined', 'left', 'project', 'invite', 'changed', 'completion', 'detail'],
  data() {
    return {
      pages: [{ id: 'tasks', label: '我的任务' }, { id: 'projects', label: '我的项目' }, { id: 'messages', label: '站内消息' }],
      filters: [
        { id: 'todo', label: '待办' }, { id: 'today', label: '今日到期' }, { id: 'overdue', label: '逾期' },
        { id: 'pending', label: '我的待审 / 复核' }, { id: 'completed', label: '已完成' }, { id: 'review', label: '待我审核' }
      ],
      statusLabels, notificationLabels, todo: [], pending: [], completed: [], review: [], messages: [],
      request: 0, completedReady: false, completedLoading: false, loadingMessages: true,
      page: 'tasks', view: 'todo', projectFilter: '', date: '', search: '', unreadOnly: false, loading: true,
      taskId: '', activeMessage: null, messageTaskId: '', error: '', messageError: ''
    }
  },
  computed: {
    choices() { return [{ name: '全部项目' }, ...this.projects] },
    index: {
      get() { return Math.max(0, this.choices.findIndex(item => item.projectId === this.projectFilter)) },
      set(value) { this.projectFilter = this.choices[value]?.projectId || '' }
    },
    reviewProjects() {
      return this.projects.filter(project => ['owner','admin'].includes(project.role) && project.workflow?.preset !== 'personal')
    },
    canReviewProjects() { return this.reviewProjects.length > 0 },
    buckets() {
      const today = dateParts().date
      const query = this.search.trim().toLocaleLowerCase()
      const filter = rows => rows.filter(task => (!this.projectFilter || this.projectFilter === task.projectId) &&
        (!this.date || (Number.isFinite(task.dueAt) && dateParts(task.dueAt).date === this.date)) &&
        (task.title + ' ' + (task.projectName || '')).toLocaleLowerCase().includes(query))
      const todo = filter(this.todo)
      return {
        todo, today: todo.filter(task => Number.isFinite(task.dueAt) && dateParts(task.dueAt).date === today),
        overdue: todo.filter(task => task.overdue), pending: filter(this.pending), completed: filter(this.completed), review: filter(this.review)
      }
    },
    rows() { return this.buckets[this.view] },
    unreadCount() { return this.messages.filter(item => !item.readAt).length },
    visibleMessages() { return this.unreadOnly ? this.messages.filter(item => !item.readAt) : this.messages }
  },
  watch: {
    revision() { this.reloadTaskLists(); this.loadMessages() }
  },
  mounted() { this.loadTasks(); this.loadMessages() },
  methods: {
    formatTime,
    focusSearch() {
      this.page = 'tasks'
      this.$nextTick(() => {
        // #ifdef H5
        const input = this.$refs.taskSearch
        input?.focus({ preventScroll: true })
        input?.select()
        // #endif
      })
    },
    showProjects(focusJoin) {
      this.page = 'projects'
      if (focusJoin) this.$nextTick(() => this.$refs.personalProjects?.focusJoin())
    },
    filterProject(projectId, completed) {
      this.projectFilter = projectId
      this.date = ''
      this.search = ''
      this.selectView(completed ? 'completed' : 'todo')
      this.focusSearch()
    },
    openProject(projectId, view) { this.$emit('project', projectId, view) },
    joinedProject(project) {
      this.$emit('joined', project)
      this.$nextTick(() => this.reloadTaskLists())
    },
    leftProject(projectId) {
      this.$emit('left', projectId)
      if (this.projectFilter === projectId) this.projectFilter = ''
      this.taskId = ''
      this.activeMessage = null
      this.messageTaskId = ''
      this.$nextTick(() => { this.reloadTaskLists(); this.loadMessages() })
    },
    action(task) {
      if (task.canReview) return task.status === 'recheck' ? '处理复核' : '处理审核'
      if (task.canConfirmRecheck) return '确认复核'
      if (task.blockingTaskIds?.length) return '查看前置'
      if (task.status === 'ready' && task.startMode === 'automatic') return '等待自动开工'
      if (task.status === 'in_progress' && task.reviewMode === 'executor') return '提交并完成'
      return { ready: '开始任务', in_progress: '提交成果', changes_requested: '查看反馈并补交' }[task.status] || '查看详情'
    },
    taskNote(task) {
      if (task.blockingTaskIds?.length) return '等待 ' + task.blockingTaskIds.length + ' 项前置'
      if (task.status === 'scheduled' && task.plannedStartAt) return formatTime(task.plannedStartAt) + ' 可开始'
      if (task.submission?.versionNo) return '第 ' + task.submission.versionNo + ' 版'
      return ''
    },
    async readAcrossProjects(projects, method, filters, include) {
      const queue = [...projects]
      const rows = []
      const failures = []
      const worker = async () => {
        while (queue.length) {
          const project = queue.shift()
          try {
            const items = await listAll(method, { projectId: project.projectId, ...filters })
            rows.push(...items.filter(include).map(row => ({ ...row, projectName: project.name })))
          } catch (error) { failures.push(project.name + '：' + error.message) }
        }
      }
      await Promise.all([worker(), worker(), worker()])
      return { rows, failures }
    },
    async loadTasks() {
      const request = ++this.request
      this.loading = true
      this.error = ''
      const settled = await Promise.allSettled([
        listAll('listMyTasks', { view: 'todo' }),
        listAll('listMyTasks', { view: 'pending_review' }),
        this.readAcrossProjects(this.reviewProjects, 'listPendingReviews', {}, row => row.canReview)
      ])
      if (request !== this.request) return
      if (settled[0].status === 'fulfilled') this.todo = settled[0].value
      if (settled[1].status === 'fulfilled') this.pending = settled[1].value
      const review = settled[2].value
      if (review) this.review = review.rows.sort((a,b) => (b.submission?.submittedAt || 0) - (a.submission?.submittedAt || 0))
      const failures = settled.filter(result => result.status === 'rejected').map(result => result.reason.message)
      this.error = [...failures, ...(review?.failures || [])].join(' · ')
      this.loading = false
    },
    async loadMessages() {
      this.loadingMessages = true
      this.messageError = ''
      try { this.messages = await listAll('listMyNotifications') }
      catch (error) { this.messageError = error.message }
      finally { this.loadingMessages = false }
    },
    async selectView(id) {
      this.view = id
      if (id !== 'completed' || this.completedReady || this.completedLoading) return
      this.completedLoading = true
      try {
        const { rows, failures } = await this.readAcrossProjects(this.projects, 'listProjectTasks', { assigneeUid: this.uid, status: 'approved' }, () => true)
        this.completed = rows.sort((a,b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity))
        this.completedReady = failures.length === 0
        if (failures.length) this.error = '已完成任务读取失败 · ' + failures.join(' · ')
      } finally { this.completedLoading = false }
    },
    reloadTaskLists() {
      this.completedReady = false
      this.loadTasks()
      if (this.view === 'completed') this.selectView('completed')
    },
    inspect(taskId) { this.taskId = taskId },
    forgetTask(taskId) {
      if (this.taskId === taskId) this.taskId = ''
      if (this.messageTaskId === taskId) this.messageTaskId = ''
    },
    taskChanged(projectId) {
      this.$emit('changed', projectId)
      this.reloadTaskLists()
    },
    async openMessage(item) {
      this.activeMessage = item
      this.messageTaskId = item.taskId || ''
      this.messageError = ''
      if (!item.readAt) {
        try {
          const result = await callProject('markRead', { notificationId: item.notificationId })
          item.readAt = result.readAt
        } catch (error) { this.messageError = error.message }
      }
    }
  }
}
</script>

<style src="@/styles/personal-workbench.css"></style>
