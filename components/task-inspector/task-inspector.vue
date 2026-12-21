<template>
  <section class="inspector" aria-label="当前任务">
    <template v-if="selected">
      <header class="inspector-heading">
        <h2>{{ selected.title }}</h2>
        <span class="tag" :class="selected.status">{{ statusLabels[selected.status] || selected.status }}</span>
      </header>
      <section class="inspector-time">
        <h3>任务时间</h3>
        <dl class="facts">
          <dt>计划开始</dt><dd>{{ selected.plannedStartAt ? formatTime(selected.plannedStartAt) : '未设置' }}</dd>
          <dt>实际开工</dt><dd>{{ selected.startedAt ? formatTime(selected.startedAt) : '未记录' }}</dd>
          <dt>截止时间</dt><dd>{{ selected.dueAt ? formatTime(selected.dueAt) : '未设置' }}</dd>
        </dl>
      </section>
      <dl class="facts">
        <dt>执行人</dt>
        <dd class="person">
          <member-avatar v-if="assignee" :src="assignee.avatar" :name="assignee.nickname" :size="20" :role="assignee.role" />
          <span>{{ assignee?.nickname || '待分配' }}</span>
        </dd>
        <dt>开工方式</dt><dd>{{ selected.startMode === 'automatic' ? '满足条件自动开工' : '执行人手动开工' }}</dd>
        <dt>审核方式</dt><dd>{{ selected.reviewMode === 'executor' ? '提交即完成' : '人工审核' }}</dd>
        <template v-if="selected.reviewMode !== 'executor'">
          <dt>审核人</dt>
          <dd class="person">
            <avatar-stack v-if="reviewers.length" :members="reviewers" :max="4" :size="20" />
            <span>{{ reviewerText }}</span>
          </dd>
        </template>
      </dl>
      <section class="inspector-group">
        <h3>交付物与验收</h3>
        <p class="muted">{{ selected.deliverable || '未设置交付物' }}</p>
        <p class="muted">{{ selected.acceptanceCriteria || '未设置验收要求' }}</p>
      </section>
      <section class="inspector-group">
        <h3>前置任务</h3>
        <template v-for="id in selected.prerequisiteIds" :key="id">
          <button v-if="taskById[id]" class="dependency" @click="$emit('select', id)">{{ taskById[id].title }}</button>
          <p v-else class="muted small">前置任务暂不可查看</p>
        </template>
        <p v-if="!selected.prerequisiteIds?.length" class="muted small">无前置任务</p>
        <p v-else-if="selected.blockingTaskIds?.length" class="muted small">等待通过 · {{ blockingTitles }}</p>
        <p v-if="manager && !canEditDependencies(selected)" class="muted small">已开工，前置关系已锁定。</p>
      </section>
      <section class="inspector-group">
        <h3>后续任务</h3>
        <button v-for="task in following" :key="task.taskId" class="dependency" @click="$emit('select', task.taskId)">{{ task.title }}</button>
        <p v-if="!following.length" class="muted small">无后续任务</p>
      </section>
      <div class="inspector-actions">
        <button class="wb-control" :disabled="busy" @click="$emit('detail', selected.taskId)">任务详情</button>
        <template v-if="manager">
          <button class="wb-control" :disabled="busy" @click="$emit('edit', selected)">{{ selected.status === 'approved' ? '推进方式' : '编辑任务' }}</button>
          <button v-if="selected.status === 'draft'" class="primary" :disabled="busy" @click="$emit('publish', selected)">发布任务</button>
          <button v-else class="primary" :disabled="busy" @click="$emit('delivery', selected.taskId)">成果与审核</button>
          <button v-if="selected.status === 'approved'" class="wb-control" :disabled="busy" @click="$emit('revoke', selected)">撤回验收</button>
          <button v-if="['pending_review','recheck','approved'].includes(selected.status)" class="wb-control" :disabled="busy" @click="$emit('review-basis', selected)">调整验收依据</button>
          <button v-if="['waiting','scheduled','ready'].includes(selected.status)" class="wb-control" :disabled="busy" @click="$emit('withdraw')">撤回派发</button>
          <button class="wb-control is-danger" :disabled="busy" @click="$emit('remove')">删除任务</button>
        </template>
      </div>
    </template>
    <p v-else class="muted small">选中任务查看计划和前置依赖。</p>
  </section>
</template>

<script>
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import AvatarStack from '@/components/member-avatar/avatar-stack.vue'
import { formatTime, statusLabels } from '@/services/project.js'
import { acceptsDependencies } from '@/services/task-network.mjs'

export default {
  components: { MemberAvatar, AvatarStack },
  props: {
    selected: Object,
    tasks: { type: Array, required: true },
    members: { type: Object, required: true },
    manager: Boolean,
    busy: Boolean
  },
  emits: ['select', 'detail', 'edit', 'publish', 'delivery', 'revoke', 'review-basis', 'remove', 'withdraw'],
  data() { return { statusLabels } },
  computed: {
    assignee() { return this.members[this.selected?.assigneeUid] },
    taskById() { return Object.fromEntries(this.tasks.map(task => [task.taskId, task])) },
    following() {
      return this.tasks.filter(task => task.prerequisiteIds?.includes(this.selected?.taskId))
    },
    blockingTitles() {
      return (this.selected?.blockingTaskIds || []).map(id => this.taskById[id]?.title || '前置任务').join('、')
    },
    reviewers() {
      const ids = this.selected?.reviewerUids || (this.selected?.reviewerUid ? [this.selected.reviewerUid] : [])
      return ids.map(uid => this.members[uid] || { uid, nickname: '项目成员' })
    },
    reviewerText() {
      return this.reviewers.map(member => member.nickname || '项目成员').join('、') || '组长或管理员，提交人回避'
    }
  },
  methods: { formatTime, canEditDependencies: acceptsDependencies }
}
</script>

<style scoped>
.inspector { overflow: auto; }
.inspector-heading { display:flex; align-items:flex-start; justify-content:space-between; flex-wrap:wrap; gap:6px; }
.inspector-heading h2 { font-size:16px; overflow-wrap:anywhere; }
.inspector .facts { grid-template-columns:72px minmax(0,1fr); overflow-wrap:anywhere; }
.inspector-time { padding:9px 11px; margin-top:10px; border:1px solid var(--line); border-radius:8px; background:var(--raised); }
.inspector-time .facts { margin:5px 0 0; }
.person { display:flex; align-items:center; flex-wrap:wrap; gap:6px; }
.inspector-group { padding-top:10px; margin-top:11px; border-top:1px solid var(--line); }
.inspector-group h3 { margin-bottom:4px; }
.inspector-group p { white-space:pre-wrap; overflow-wrap:anywhere; }
.inspector .dependency { display:block; width:100%; padding:5px 8px; background:transparent; color:var(--accent-strong); border:1px solid transparent; border-radius:6px; text-align:left; white-space:normal; overflow-wrap:anywhere; font-size:13px; }
.inspector .dependency:hover { background:var(--soft); border-color:var(--accent-border); }
.inspector-actions { display:flex; align-items:center; flex-wrap:wrap; gap:6px; margin-top:12px; }
</style>
