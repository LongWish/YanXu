<template>
  <section class="personal">
    <header class="personal-heading">
      <div><h1>个人工作台</h1><p class="muted">{{ actor }} · 查看跨项目任务、审核与消息</p></div>
      <button class="secondary" @click="$emit('preferences')">新项目默认设置</button>
    </header>
    <nav class="personal-nav" aria-label="个人工作台">
      <button v-for="item in pages" :key="item.id" class="secondary" :aria-pressed="page === item.id" @click="page = item.id">
        {{ item.label }}<span v-if="item.id === 'messages' && unreadCount"> {{ unreadCount }}</span>
      </button>
    </nav>
    <p v-if="error" class="desk-error" role="alert">{{ error }}</p>
    <template v-if="page === 'tasks'">
      <div class="personal-views" aria-label="任务筛选">
        <button v-for="item in filters" :key="item.id" class="secondary" :aria-pressed="view === item.id" @click="selectView(item.id)">{{ item.label }}</button>
      </div>
      <div class="personal-filters">
        <input id="personal-task-search" ref="taskSearch" v-model="search" placeholder="搜索任务或项目" aria-label="搜索个人任务" />
        <div class="personal-filter"><span>所属项目</span>
          <workbench-select v-model="index" :options="choices" label-key="name" label="所属项目" />
        </div>
        <label class="personal-filter">截止日期
          <picker mode="date" :value="date" @change="date = $event.detail.value"><view class="wb-control wb-date-trigger">{{ date || '选择日期' }}<i class="wb-chevron" aria-hidden="true"></i></view></picker>
        </label>
        <button v-if="date || search || index" class="text-button" @click="date = ''; search = ''; index = 0">清除筛选</button>
      </div>
      <div class="personal-layout">
        <section class="personal-group">
          <h2>{{ filters.find(item => item.id === view).label }} <span>{{ rows.length }} 项</span></h2>
          <button class="personal-row" v-for="task in rows" :key="task.taskId" :aria-current="selected?.taskId === task.taskId ? 'true' : 'false'" @click="inspect(task)">
            <span class="personal-row-title"><strong>{{ task.title }}</strong><small>{{ task.projectName }} · {{ task.dueAt ? (task.overdue ? '已逾期 · ' : '') + formatTime(task.dueAt) : '未定截止' }}</small></span>
            <span class="personal-row-status"><span class="tag" :class="task.status">{{ statusLabels[task.status] }}</span></span>
            <span class="personal-row-action">{{ action(task) }} →</span>
          </button>
          <p v-if="!rows.length" class="empty">{{ (loading || (view === 'completed' && completedLoading)) ? '正在读取…' : '没有符合条件的任务。' }}</p>
        </section>
        <aside class="personal-details" aria-label="当前任务">
          <template v-if="selected">
            <p class="personal-detail-project">{{ selected.projectName }}</p>
            <div class="detail-title"><h2>{{ selected.title }}</h2><span class="tag" :class="selected.status">{{ statusLabels[selected.status] }}</span></div>
            <dl class="facts">
              <dt>计划开始</dt><dd>{{ selected.plannedStartAt ? formatTime(selected.plannedStartAt) : '前置齐备后' }}</dd>
              <dt>推进方式</dt><dd>{{ selected.startMode === 'automatic' ? '自动开工' : '手动开工' }} · {{ selected.reviewMode === 'executor' ? '提交即完成' : '人工审核' }}</dd>
              <dt>截止时间</dt><dd>{{ formatTime(selected.dueAt) }}</dd>
              <dt>交付物</dt><dd>{{ selected.deliverable || '未填写' }}</dd>
              <dt>验收要求</dt><dd>{{ selected.acceptanceCriteria || '未填写' }}</dd>
            </dl>
            <p v-if="selected.blockingTaskIds?.length" class="personal-feedback">等待 {{ selected.blockingTaskIds.length }} 项前置任务通过。</p>
            <p v-if="selected.progressNote" class="personal-feedback">最近进展 {{ selected.progressNote }}</p>
            <p v-if="versions[0]?.reviewComment" class="personal-feedback">第 {{ versions[0].versionNo }} 版反馈 {{ versions[0].reviewComment }}</p>
            <div class="actions personal-detail-actions">
              <button class="primary" @click="$emit('open', selected.taskId, selected.submission?.submissionId)">{{ action(selected) }} →</button>
            </div>
            <details v-if="versions.length" class="personal-history">
              <summary>成果历史（{{ versions.length }} 版）</summary>
              <button class="attention-row" v-for="item in versions" :key="item.submissionId" @click="$emit('open', selected.taskId, item.submissionId)">
                <span><strong>第 {{ item.versionNo }} 版 · {{ formatTime(item.submittedAt) }}</strong><small>{{ item.summary }}</small></span>
              </button>
            </details>
          </template>
          <template v-else><h2>任务详情</h2><p class="muted small">选择任务，查看交付要求和下一步操作。</p></template>
        </aside>
      </div>
    </template>

    <section v-else-if="page === 'projects'" class="single-panel">
      <div class="panel-heading"><h2>我的项目</h2><button class="secondary" @click="$emit('join')">邀请码加入</button></div>
      <section v-for="group in projectGroups" :key="group.label" class="section">
        <h3>{{ group.label }}</h3>
        <button v-for="project in group.items" :key="project.projectId" class="attention-row" @click="$emit('project', project.projectId)">
          <span><strong>{{ project.name }}</strong><small>{{ roleLabels[project.role] }} · {{ project.dueAt ? formatTime(project.dueAt) : '未定截止' }}</small></span>
          <span class="attention-action">打开项目 →</span>
        </button>
        <p v-if="!group.items.length" class="empty">暂无项目</p>
      </section>
    </section>

    <section v-else class="single-panel">
      <div class="panel-heading"><h2>站内消息</h2><button class="secondary" :aria-pressed="unreadOnly" @click="unreadOnly = !unreadOnly">只看未读</button></div>
      <button v-for="item in visibleMessages" :key="item.notificationId" class="personal-row" @click="openMessage(item)">
        <span class="personal-row-title"><strong>{{ notificationLabels[item.type] || '任务动态' }}</strong><small>{{ item.projectName }}{{ item.taskTitle ? ' · ' + item.taskTitle : '' }}</small></span>
        <small>{{ formatTime(item.createdAt) }}</small>
        <span class="personal-row-action">{{ item.readAt ? '已读' : '未读' }} {{ item.taskId ? '→' : '' }}</span>
      </button>
      <p v-if="!visibleMessages.length" class="empty">{{ loading ? '正在读取…' : '暂无消息。' }}</p>
    </section>
  </section>
</template>

<script>
import WorkbenchSelect from '@/components/workbench-select/workbench-select.vue'
import { callProject, listAll, dateParts, formatTime, notificationLabels, roleLabels, statusLabels } from '@/services/project.js'

export default {
  components: { WorkbenchSelect },
  props: { projects: { type: Array, required: true }, actor: String, uid: { type: String, required: true } },
  emits: ['open', 'join', 'project', 'preferences'],
  data() {
    return {
      pages: [{ id: 'tasks', label: '我的任务' }, { id: 'projects', label: '我的项目' }, { id: 'messages', label: '站内消息' }],
      filters: [
        { id: 'todo', label: '待办' }, { id: 'today', label: '今日到期' }, { id: 'overdue', label: '逾期' },
        { id: 'pending', label: '我的待审 / 复核' }, { id: 'completed', label: '已完成' }, { id: 'review', label: '待我审核' }
      ],
      statusLabels, roleLabels, notificationLabels, request: 0, versions: [], todo: [], pending: [], completed: [], review: [], messages: [],
      completedReady: false, completedLoading: false,
      page: 'tasks', view: 'todo', index: 0, date: '', search: '', unreadOnly: false, loading: true, selected: null, error: ''
    }
  },
  computed: {
    choices() { return [{ name: '全部项目' }, ...this.projects] },
    projectGroups() {
      return [
        { label: '我管理的项目', items: this.projects.filter(project => ['owner', 'admin'].includes(project.role)) },
        { label: '我参与的项目', items: this.projects.filter(project => project.role === 'member') }
      ]
    },
    rows() {
      const today = dateParts().date
      const query = this.search.trim().toLocaleLowerCase()
      const source = { review: this.review, pending: this.pending, completed: this.completed }[this.view] ?? this.todo
      return source.filter(task => {
        const due = Number.isFinite(task.dueAt) ? dateParts(task.dueAt).date : ''
        return (!this.index || task.projectId === this.choices[this.index]?.projectId) &&
          (!this.date || due === this.date) && (this.view !== 'today' || due === today) &&
          (this.view !== 'overdue' || task.overdue) &&
          (task.title + ' ' + (task.projectName || '')).toLocaleLowerCase().includes(query)
      })
    },
    unreadCount() { return this.messages.filter(item => !item.readAt).length },
    visibleMessages() { return this.unreadOnly ? this.messages.filter(item => !item.readAt) : this.messages }
  },
  watch: {
    rows(next) {
      if (this.selected && !next.some(item => item.taskId === this.selected.taskId)) this.selected = null
    }
  },
  async mounted() {
    const settled = await Promise.allSettled([
      listAll('listMyTasks', { view: 'todo' }).then(items => { this.todo = items }),
      listAll('listMyTasks', { view: 'pending_review' }).then(items => { this.pending = items }),
      listAll('listMyNotifications').then(items => { this.messages = items }),
      this.readReviews()
    ])
    const failures = settled.filter(result => result.status === 'rejected').map(result => result.reason.message)
    if (failures.length) this.error = failures.join(' · ')
    this.loading = false
  },
  methods: {
    formatTime,
    focusSearch() {
      this.page = 'tasks'
      this.$nextTick(() => {
        // #ifdef H5
        const input = this.$refs.taskSearch?.$el?.querySelector('input')
        input?.focus({ preventScroll: true })
        input?.select()
        // #endif
      })
    },
    action(task) {
      if (task.canReview) return '处理审核'
      if (task.canConfirmRecheck) return '确认复核'
      if (task.blockingTaskIds?.length) return '查看前置'
      if (task.status === 'ready' && task.startMode === 'automatic') return '等待自动开工'
      if (task.status === 'in_progress' && task.reviewMode === 'executor') return '提交并完成'
      return { ready: '开始任务', in_progress: '提交成果', changes_requested: '查看反馈并补交' }[task.status] || '查看详情'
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
    async readReviews() {
      const { rows, failures } = await this.readAcrossProjects(this.projectGroups[0].items, 'listPendingReviews', {}, row => row.canReview)
      this.review = rows.sort((a,b) => (b.submission?.submittedAt || 0) - (a.submission?.submittedAt || 0))
      if (failures.length) throw new Error('审核队列读取失败 · ' + failures.join(' · '))
    },
    async selectView(id) {
      this.view = id
      if (id !== 'completed' || this.completedReady || this.completedLoading) return
      this.completedLoading = true
      try {
        const { rows, failures } = await this.readAcrossProjects(this.projects, 'listProjectTasks', {
          assigneeUid: this.uid, status: 'approved'
        }, () => true)
        this.completed = rows.sort((a,b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity))
        this.completedReady = failures.length === 0
        if (failures.length) this.error = '已完成任务读取失败 · ' + failures.join(' · ')
      } finally { this.completedLoading = false }
    },
    async inspect(task) {
      this.selected = { ...task }
      this.versions = []
      const request = ++this.request
      try {
        const [detail, history] = await Promise.all([
          callProject('getTask', { taskId: task.taskId }), listAll('listSubmissions', { taskId: task.taskId })
        ])
        if (request !== this.request || this.selected?.taskId !== task.taskId) return
        this.selected = { ...task, ...detail }
        this.versions = history
      } catch (error) {
        if (request === this.request && this.selected?.taskId === task.taskId) this.error = error.message
      }
    },
    async openMessage(item) {
      if (!item.readAt) {
        try {
          const result = await callProject('markRead', { notificationId: item.notificationId })
          item.readAt = result.readAt
        } catch (error) { this.error = error.message }
      }
      if (item.taskId) this.$emit('open', item.taskId, item.submissionId)
    }
  }
}
</script>
