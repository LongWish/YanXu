<template>
  <section class="project-delivery">
    <h2>{{ manager ? '成果与审核' : '成果记录' }}</h2>
    <div class="delivery-shell">
      <aside class="delivery-queue" aria-label="项目成果列表">
        <div v-if="manager" class="delivery-filters" role="group" aria-label="成果分类">
          <component :is="'button'" type="button" v-for="section in sections" :key="section.id" class="wb-control is-quiet"
            :aria-pressed="group === section.id" @click="selectGroup(section.id)">
            {{ section.label }}<span v-if="section.id !== 'records'">{{ queues[section.id].length }}</span>
          </component>
        </div>
        <component :is="'input'" id="delivery-task-search" class="wb-input" type="text" :value="query"
          placeholder="搜索任务或执行人" aria-label="搜索任务或执行人" @input="query = $event.target.value" />
        <div class="delivery-list">
          <component :is="'button'" type="button" v-for="item in visibleItems" :key="item.taskId" class="delivery-row"
            :aria-current="selected?.taskId === item.taskId ? 'true' : undefined"
            @click="select(item.taskId, item.submission?.submissionId)">
            <strong>{{ item.title }}</strong>
            <span class="delivery-meta">
              <span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span>
              <small v-if="item.submission?.versionNo">第 {{ item.submission.versionNo }} 版</small>
              <small>{{ memberNames[item.assigneeUid] || '待分配' }}</small>
            </span>
            <small v-if="item.submission?.submittedAt">{{ formatTime(item.submission.submittedAt) }}</small>
          </component>
          <p v-if="!visibleItems.length" class="delivery-empty">
            {{ query.trim() ? '没有匹配的成果。' : emptyText[group] }}
          </p>
        </div>
      </aside>
      <div class="delivery-main">
        <task-detail v-if="selected" :key="selected.taskId" :id="selected.taskId" :requested-version="selection.version"
          :uid="uid" :revision="selected.version" embedded delivery
          @full="(id, version) => $emit('open', id, version)" @changed="$emit('changed', $event)" />
        <p v-else-if="queues[group].length" class="delivery-empty">选择一项成果查看版本和验收要求。</p>
      </div>
    </div>
  </section>
</template>

<script>
import TaskDetail from '@/components/task-detail/task-detail.vue'
import { formatTime, statusLabels } from '@/services/project.js'

const sections = [
  { id: 'mine', label: '待我审核' },
  { id: 'waiting', label: '等待前置' },
  { id: 'records', label: '成果记录' }
]

const emptyText = {
  mine: '当前没有待你审核的成果。',
  waiting: '当前没有等待前置通过的审核。',
  records: '当前项目还没有成果记录。'
}

export default {
  components: { TaskDetail },
  props: {
    uid: { type: String, required: true },
    tasks: { type: Array, required: true },
    reviews: { type: Array, required: true },
    memberNames: { type: Object, required: true },
    request: { type: Object, default: null },
    manager: Boolean
  },
  emits: ['open', 'changed'],
  data() {
    return { group: this.manager ? 'mine' : 'records', query: '', selection: null, sections, emptyText, statusLabels }
  },
  computed: {
    queues() {
      const reviewByTask = new Map(this.reviews.map(item => [item.taskId, item]))
      return {
        mine: this.reviews.filter(item => item.canReview),
        waiting: this.reviews.filter(item => item.blockingTaskIds?.length),
        records: this.tasks.filter(item => item.submissionCount > 0 || item.currentSubmissionId || reviewByTask.has(item.taskId))
          .map(item => reviewByTask.get(item.taskId) ?? item)
      }
    },
    selected() { return this.tasks.find(task => task.taskId === this.selection?.taskId) },
    visibleItems() {
      const query = this.query.trim().toLocaleLowerCase()
      return this.queues[this.group].filter(task => !query || [task.title, this.memberNames[task.assigneeUid] || ''].some(value => value.toLocaleLowerCase().includes(query)))
    }
  },
  watch: {
    request: { immediate: true, handler(request) {
      if (!request) {
        this.selectGroup(this.manager ? 'mine' : 'records')
        return
      }
      this.query = ''
      this.group = (this.manager && ['mine', 'waiting'].find(group =>
        this.queues[group].some(item => item.taskId === request.taskId))) || 'records'
      this.select(request.taskId, request.version)
    } }
  },
  methods: {
    formatTime,
    selectGroup(group) {
      this.group = group
      this.query = ''
      const first = group === 'mine' ? this.queues.mine[0] : null
      this.selection = first ? { taskId: first.taskId, version: first.submission?.submissionId || '' } : null
    },
    select(taskId, version = '') { this.selection = { taskId, version } }
  }
}
</script>

<style scoped>
.project-delivery { padding: 18px 0 12px; }
.project-delivery > h2 { margin-bottom: 12px; font-size: 19px; }
.delivery-shell { display: grid; grid-template-columns: minmax(220px, 272px) minmax(0, 1fr); align-items: start; gap: 16px; }
.delivery-queue, .delivery-main { min-width: 0; }
.delivery-queue { display: grid; gap: 10px; padding: 10px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper); }
.delivery-filters { display: flex; flex-wrap: wrap; gap: 3px; }
.delivery-filters .wb-control { padding: 3px 5px; gap: 3px; font-size: 12px; }
.delivery-list { display: grid; gap: 4px; max-height: 55vh; overflow: auto; }
.delivery-row {
  display: grid; gap: 3px; padding: 8px 9px; border: 1px solid transparent; border-radius: 7px;
  background: var(--raised); color: var(--ink); text-align: left; white-space: normal; overflow-wrap: anywhere;
}
.delivery-row:is(:hover, [aria-current="true"]) { background: var(--soft); border-color: var(--accent-line); }
.delivery-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.delivery-row small, .delivery-empty { color: var(--muted); font-size: 12px; }
.delivery-empty { padding: 9px 5px; }
.delivery-main > .delivery-empty { padding: 20px; border: 1px solid var(--line); border-radius: 12px; background: var(--paper); }
@container workbench (max-width: 690px) {
  .delivery-shell { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .delivery-list { max-height: 32vh; }
}
</style>
