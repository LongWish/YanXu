<template>
  <section class="personal">
    <header class="personal-heading">
      <div><h1>个人工作台</h1><p class="muted">查看 {{ actor }} 在各个项目中负责的任务和提交结果。</p></div>
      <div class="personal-filters">
        <input v-model="search" placeholder="搜索我的任务" aria-label="搜索个人任务" />
        <label class="personal-filter">所属项目
          <picker :range="choices" range-key="name" :value="index" @change="index = Number($event.detail.value)">{{ choices[index].name }} ⌄</picker>
        </label>
      </div>
    </header>
    <button v-if="!projects.length" class="secondary" @click="$emit('join')">邀请码加入</button>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="personal-layout">
      <div id="personal-lists">
        <section class="personal-group" v-for="group in groups" :key="group.title">
          <h2>{{ group.title }} <span>{{ group.rows.length }}</span></h2>
          <button class="personal-row" v-for="task in group.rows" :key="task.taskId" :aria-current="selected === task ? 'true' : 'false'" @click="inspect(task)">
            <span class="personal-row-title"><strong>{{ task.title }}</strong><small>{{ task.projectName }} · {{ task.dueAt ? (task.overdue ? '已逾期 · ' : '') + formatTime(task.dueAt) : '未定截止' }}</small></span>
            <span class="personal-row-status"><span class="tag" :class="task.status">{{ statusLabels[task.status] }}</span></span>
            <span class="personal-row-action">{{ action(task) }} →</span>
          </button>
          <p v-if="!group.rows.length" class="empty">{{ loading ? '正在读取…' : group.empty }}</p>
        </section>
      </div>
      <aside class="personal-details">
        <template v-if="selected">
          <p class="personal-detail-project">{{ selected.projectName }}</p>
          <div class="detail-title"><h2>{{ selected.title }}</h2><span class="tag" :class="selected.status">{{ statusLabels[selected.status] }}</span></div>
          <dl class="facts">
            <dt>计划开始</dt><dd>{{ selected.plannedStartAt ? formatTime(selected.plannedStartAt) : '前置齐备后' }}</dd>
            <dt>开工方式</dt><dd>{{ selected.startMode === 'automatic' ? '自动开工' : '执行人手动开工' }}</dd>
            <dt>截止时间</dt><dd>{{ selected.dueAt ? formatTime(selected.dueAt) : '未设置' }}</dd>
            <dt>交付物</dt><dd>{{ selected.deliverable || '未填写' }}</dd>
            <dt>验收要求</dt><dd>{{ selected.acceptanceCriteria || '未填写' }}</dd>
          </dl>
          <p v-if="selected.progressNote" class="personal-feedback">{{ selected.progressNote }}</p>
          <p v-if="versions[0]?.reviewComment" class="personal-feedback">{{ versions[0].reviewComment }}</p>
          <p v-if="versions.length" class="personal-version">最新成果 · 第 {{ versions[0].versionNo }} 版</p>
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
        <template v-else><h2>任务详情</h2><p class="muted small">选择一项任务，查看交付要求、成果版本和下一步操作。</p></template>
      </aside>
    </div>
  </section>
</template>

<script>
import { callProject, listAll, formatTime, statusLabels } from '@/services/project.js'
export default {
  props: { projects:Array, actor:String },
  emits: ['open','join'],
  data() {
    return { statusLabels, request:0, versions:[], tasks:[], index:0, search:'', loading:true, selected:null, error:'' }
  },
  computed: {
    choices() { return [{name:'全部项目'}, ...this.projects] },
    groups() {
      const query = this.search.trim().toLowerCase()
      const rows = this.tasks.filter(task => (!this.index || task.projectId === this.choices[this.index]?.projectId) &&
        (task.title + ' ' + task.projectName).toLowerCase().includes(query))
      const actionable = task => !task.blockingTaskIds?.length &&
        (['ready','in_progress','changes_requested'].includes(task.status) || task.canConfirmRecheck)
      return [
        {title:'待我处理', rows:rows.filter(task => !task.review && actionable(task)), empty:'当前没有需要你处理的任务。'},
        {title:'等待中', rows:rows.filter(task => !task.review && !actionable(task)), empty:'当前没有等待中的任务。'},
        {title:'待我审核', rows:rows.filter(task => task.review)}
      ].filter(group => group.empty || group.rows.length)
    }
  },
  watch: {
    index() { this.selected = null },
    search() { this.selected = null }
  },
  async mounted() {
    try {
      const [active, pending] = await Promise.all(['todo','pending_review'].map(view => listAll('listMyTasks', {view})))
      const names = new Map(this.projects.map(project => [project.projectId, project.name]))
      this.tasks = [...active, ...pending].map(task => ({...task, projectName:task.projectName || names.get(task.projectId)}))
      const queue = this.projects.filter(project => ['owner','admin'].includes(project.role))
      const worker = async () => {
        while (queue.length) {
          const project = queue.shift()
          try {
            const reviews = await listAll('listPendingReviews', {projectId:project.projectId})
            this.tasks.push(...reviews.filter(row => row.canReview).map(row => ({
              ...row, projectId:project.projectId, projectName:project.name, review:true
            })))
          } catch (error) { this.error = project.name + ' 审核队列读取失败，' + error.message }
        }
      }
      await Promise.all([worker(), worker(), worker()])
    } catch (error) { this.error = error.message }
    finally { this.loading = false }
  },
  methods: {
    formatTime,
    action(task) {
      if (task.review) return '处理审核'
      if (task.blockingTaskIds?.length) return '查看详情'
      if (task.status === 'in_progress' && task.reviewMode === 'executor') return '提交并完成'
      if (task.canConfirmRecheck) return '确认原成果'
      return { ready:'开始任务', in_progress:'提交成果', changes_requested:'查看反馈并补交' }[task.status] || '查看详情'
    },
    async inspect(task) {
      this.selected = task
      this.versions = []
      const request = ++this.request
      try {
        const [detail, history] = await Promise.all([
          callProject('getTask', {taskId:task.taskId}), listAll('listSubmissions',{taskId:task.taskId})
        ])
        if (request !== this.request || this.selected !== task) return
        Object.assign(task, detail)
        this.versions = history
      } catch (error) { if (request === this.request) this.error = error.message }
    }
  }
}
</script>
