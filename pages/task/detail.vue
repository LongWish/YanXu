<template>
  <view class="work"><view class="frame narrow">
    <view class="top">
      <view><text class="brand">{{ project?.name || '研序' }}</text><text class="heading">{{ task?.title || '任务详情' }}</text></view>
      <button class="btn" :disabled="busy" @click="load">刷新</button>
    </view>
    <view v-if="error" class="notice">{{ error }}</view>
    <text v-if="busy && !task" class="meta">正在读取任务…</text>
    <template v-if="task">
      <view class="panel task-summary">
        <view class="row"><text class="section">任务要求</text><text class="pill" :class="[task.status, {late: task.overdue}]">{{ statusLabels[task.status] }}{{ task.overdue ? ' · 逾期' : '' }}</text></view>
        <view class="pair task-facts">
          <view class="metric-card"><text class="meta">负责人</text><text class="entry-title">{{ people[task.assigneeUid] || '项目成员' }}</text></view>
          <view class="metric-card"><text class="meta">截止时间</text><text class="entry-title">{{ formatTime(task.dueAt) }}</text></view>
        </view>
        <text v-if="task.plannedStartAt" class="meta">计划开始 {{ formatTime(task.plannedStartAt) }}</text>
        <text class="label">交付物</text><text class="meta">{{ task.deliverable }}</text>
        <text class="label">验收要求</text><text class="meta">{{ task.acceptanceCriteria }}</text>
        <template v-if="task.prerequisiteIds.length">
          <text class="label">前置任务</text>
          <button v-for="id in task.prerequisiteIds" :key="id" class="entry" @click="openTask(id)">{{ tasksById[id]?.title || '前置任务' }} · {{ task.blockingTaskIds.includes(id) ? '尚未通过' : (statusLabels[tasksById[id]?.status] || '查看详情') }}</button>
        </template>
        <text v-if="task.progressNote" class="meta">最近进展 {{ task.progressNote }}</text>
        <text v-if="task.recheck" class="notice">待复核原因：{{ task.recheck.reason }}</text>
        <view class="actions" v-if="mine && task.status === 'ready'"><button class="btn primary" :disabled="busy" @click="mutate('startTask')">开始任务</button></view>
      </view>

      <view class="panel" v-if="canSubmit">
        <view v-if="latestReturn?.reviewComment" class="notice">
          第 {{ latestReturn.versionNo }} 版退回意见：{{ latestReturn.reviewComment }}
        </view>
        <text class="section">更新进展和成果</text>
        <text class="label">进展说明</text>
        <textarea class="field" v-model="progressNote" maxlength="4000" placeholder="记录当前完成情况" />
        <view class="actions"><button class="btn" :disabled="busy || !progressNote.trim()" @click="mutate('updateTaskProgress', { progressNote })">保存进展</button></view>
        <text class="label">成果说明</text><textarea class="field" v-model="summary" maxlength="4000" placeholder="说明这版交付的内容" />
        <text class="label">成果链接</text><input class="field" v-model="url" maxlength="2048" placeholder="https://…" />
        <text class="meta">请确认组长或管理员可以打开此链接。</text>
        <text v-if="task.blockingTaskIds.length" class="meta">前置任务通过后才能提交成果。</text>
        <view class="actions"><button class="btn primary" :disabled="busy || task.blockingTaskIds.length > 0 || !summary.trim() || !url.trim()" @click="submit">{{ task.status === 'changes_requested' ? '提交修订版' : '提交审核' }}</button></view>
      </view>

      <view v-if="canEdit" class="panel">
        <view class="row"><text class="section">任务计划</text><button class="btn" :disabled="busy" @click="editing ? editing = false : edit()"> {{ editing ? '取消编辑' : '修改计划' }}</button></view>
        <template v-if="editing">
          <text class="label">截止日期和时间（北京时间）</text>
          <view class="pair">
            <picker mode="date" :value="plan.date" @change="plan.date = $event.detail.value"><view class="select">{{ plan.date }}</view></picker>
            <picker mode="time" :value="plan.time" @change="plan.time = $event.detail.value"><view class="select">{{ plan.time }}</view></picker>
          </view>
          <template v-if="beforeStart">
            <text class="label">负责人</text>
            <picker :range="activeMembers" range-key="nickname" @change="plan.assigneeUid = activeMembers[$event.detail.value].uid"><view class="select">{{ people[plan.assigneeUid] || '选择负责人' }}</view></picker>
            <text class="label">交付物</text><textarea class="field" v-model="plan.deliverable" maxlength="4000" />
            <text class="label">验收要求</text><textarea class="field" v-model="plan.acceptanceCriteria" maxlength="4000" />
            <text class="label">前置任务</text>
            <checkbox-group @change="plan.prerequisiteIds = $event.detail.value">
              <label v-for="item in otherTasks" :key="item.taskId" class="row"><text>{{ item.title }}</text><checkbox :value="item.taskId" :checked="plan.prerequisiteIds.includes(item.taskId)" /></label>
            </checkbox-group>
          </template>
          <view class="actions"><button class="btn primary" :disabled="busy" @click="savePlan">保存计划</button></view>
        </template>
      </view>

      <view v-if="manager && ['approved', 'pending_review', 'recheck'].includes(task.status)" class="panel">
        <view class="row"><text class="section">复核变更</text>
          <button v-if="!reviewChange" class="btn" :disabled="busy" @click="editReviewChange('update_review_basis')">调整交付或前置</button>
          <button v-if="!reviewChange && task.status === 'approved'" class="btn" :disabled="busy" @click="editReviewChange('revoke_acceptance')">撤回验收</button>
        </view>
        <template v-if="reviewChange">
          <template v-if="reviewChange.action === 'update_review_basis'">
            <text class="label">交付物</text><textarea class="field" v-model="reviewChange.deliverable" :disabled="busy || !!reviewPreview" maxlength="4000" />
            <text class="label">验收要求</text><textarea class="field" v-model="reviewChange.acceptanceCriteria" :disabled="busy || !!reviewPreview" maxlength="4000" />
            <text class="label">前置任务</text>
            <checkbox-group @change="reviewChange.prerequisiteIds = $event.detail.value">
              <label v-for="item in otherTasks" :key="item.taskId" class="row"><text>{{ item.title }}</text><checkbox :value="item.taskId" :checked="reviewChange.prerequisiteIds.includes(item.taskId)" :disabled="busy || !!reviewPreview" /></label>
            </checkbox-group>
          </template>
          <text class="label">变更原因</text>
          <textarea class="field" v-model="reviewChange.reason" :disabled="busy || !!reviewPreview" maxlength="4000" />
          <view v-if="reviewPreview" class="notice">
            <text v-if="!reviewPreview.canConfirm" class="meta">此变更须由当前组长重新预览并确认。</text>
            <view v-for="item in reviewPreview.details" :key="item.field" class="meta">
              {{ reviewBasisLabels[item.field] }} · {{ displayReviewValue(item.from) }} → {{ displayReviewValue(item.to) }}
            </view>
            <view v-for="item in reviewPreview.impacts" :key="item.taskId" class="meta">
              {{ item.title }} · {{ statusLabels[item.fromStatus] || item.fromStatus }} → {{ statusLabels[item.toStatus] || item.toStatus }}
              <text v-if="item.blockingTaskIds.length"> · 等待 {{ item.blockingTaskIds.map(id => tasksById[id]?.title || id).join('、') }}</text>
            </view>
          </view>
          <view class="actions">
            <button class="btn" :disabled="busy" @click="cancelReviewChange">取消</button>
            <button v-if="reviewPreview" class="btn" :disabled="busy" @click="reviewPreview = null">继续编辑</button>
            <button v-if="!reviewPreview" class="btn primary" :disabled="busy || !reviewChange.reason.trim()" @click="previewReviewChange">预览影响</button>
            <button v-else-if="reviewPreview.canConfirm" class="btn primary" :disabled="busy" @click="confirmReviewChange">确认变更</button>
          </view>
        </template>
      </view>

      <view class="panel">
        <text class="section">成果版本</text>
        <view class="meta" v-if="!submissions.length">暂无提交</view>
        <view v-for="item in orderedSubmissions" :key="item.submissionId" class="panel">
          <view class="row"><text class="entry-title">第 {{ item.versionNo }} 版</text><text class="pill">{{ reviewLabels[item.reviewStatus] }}{{ requestedVersion === item.submissionId ? ' · 来自消息' : '' }}</text></view>
          <text class="meta">{{ people[item.submittedBy] || '项目成员' }} · {{ formatTime(item.submittedAt) }} · 当时截止 {{ formatTime(item.dueAtAtSubmission) }}</text>
          <text class="meta">{{ item.summary }}</text>
          <text v-if="item.reviewComment" class="meta">审核意见 {{ item.reviewComment }}</text>
          <text v-if="item.reviewedBy" class="meta">审核人 {{ people[item.reviewedBy] || '项目成员' }} · {{ formatTime(item.reviewedAt) }}</text>
          <text v-for="(event, index) in item.reviewHistory || []" :key="index" class="meta">
            {{ reviewEventLabels[event.action] }} · {{ people[event.by] || '项目成员' }} · {{ formatTime(event.at) }} · {{ reviewLabels[event.decision] || '' }} {{ event.reason || event.comment || '' }}
          </text>
          <view class="actions">
            <!-- #ifdef H5 -->
            <a class="btn link" :href="safeUrl(item.url)" target="_blank" rel="noopener noreferrer" v-if="safeUrl(item.url)">打开成果</a>
            <!-- #endif -->
            <!-- #ifdef APP-PLUS -->
            <button v-if="safeUrl(item.url)" class="btn" @click="openExternal(item.url)">打开成果</button>
            <!-- #endif -->
            <button class="btn" @click="copy(item.url)">复制成果链接</button>
            <button v-if="activeSubmission?.submissionId === item.submissionId && item.reviewStatus === 'pending' && item.submittedBy === uid" class="btn" :disabled="busy" @click="withdraw(item)">撤回提交</button>
          </view>
          <template v-if="activeSubmission?.submissionId === item.submissionId && manager && task.canReview !== false">
            <template v-if="item.submittedBy !== uid">
              <text class="label">审核意见（退回时必填）</text>
              <textarea class="field" v-model="comment" maxlength="4000" placeholder="填写审核意见" />
              <view class="actions">
                <button class="btn primary" :disabled="busy" @click="review('approve')">{{ task.status === 'recheck' ? '复核通过' : '审核通过' }}</button>
                <button class="btn" :disabled="busy || !comment.trim()" @click="review('return')">退回修改</button>
              </view>
            </template>
            <text v-else class="meta">本人提交的成果由其他管理员审核</text>
          </template>
        </view>
      </view>
    </template>
  </view></view>
</template>

<script>
import { callProject, listAll, dateParts, deadline, formatTime, requestId, statusLabels, taskUrl } from '@/services/project.js'

export default {
  data() {
    return {
      id: '', requestedVersion: '', uid: '', project: null, task: null, members: [], projectTasks: [], submissions: [],
      statusLabels, reviewLabels: { pending: '待审核', approved: '已通过', returned: '已退回', withdrawn: '已撤回' },
      reviewEventLabels: { original_review: '原审核', recheck: '复核决定', update_review_basis: '修改验收依据', revoke_acceptance: '撤回验收' },
      reviewBasisLabels: { deliverable: '交付物', acceptanceCriteria: '验收要求', prerequisiteIds: '前置任务' },
      busy: false, error: '', progressNote: '', summary: '', url: '', comment: '', submitAttempt: null, editing: false, plan: null,
      reviewChange: null, reviewPreview: null
    }
  },
  computed: {
    activeMembers() { return this.members.filter(member => !member.status || member.status === 'active') },
    people() {
      return Object.fromEntries(this.members.map(member => [
        member.uid, member.nickname + (['left', 'removed'].includes(member.status) ? '（已离组）' : '')
      ]))
    },
    tasksById() { return Object.fromEntries(this.projectTasks.map(task => [task.taskId, task])) },
    otherTasks() { return this.projectTasks.filter(task => task.taskId !== this.id) },
    mine() { return this.uid === this.task?.assigneeUid },
    manager() { return ['owner', 'admin'].includes(this.project?.role) },
    canSubmit() { return this.mine && ['in_progress', 'changes_requested'].includes(this.task?.status) },
    beforeStart() { return ['ready', 'waiting', 'scheduled'].includes(this.task?.status) },
    canEdit() { return this.manager && (this.beforeStart || ['in_progress', 'changes_requested'].includes(this.task?.status)) },
    latestReturn() {
      if (this.task?.status !== 'changes_requested') return null
      return this.submissions.reduce((latest, item) =>
        item.reviewStatus === 'returned' && (!latest || item.versionNo > latest.versionNo) ? item : latest, null)
    },
    activeSubmission() { return ['pending_review', 'recheck'].includes(this.task?.status) ? this.submissions.find(item => item.submissionId === this.task.currentSubmissionId) : null },
    orderedSubmissions() {
      if (!this.requestedVersion) return this.submissions
      return [...this.submissions].sort((left, right) => Number(right.submissionId === this.requestedVersion) - Number(left.submissionId === this.requestedVersion))
    }
  },
  onLoad(query) { this.id = query.taskId || ''; this.requestedVersion = query.submissionId || ''; this.uid = uniCloud.getCurrentUserInfo().uid },
  onShow() { this.load() },
  onPullDownRefresh() { this.load().finally(() => uni.stopPullDownRefresh()) },
  methods: {
    formatTime,
    openTask(id) { uni.navigateTo({ url: taskUrl(id) }) },
    copy(url) { uni.setClipboardData({ data: url }) },
    safeUrl(url) { return /^https?:[/][/]/i.test(url || '') ? url : '' },
    // #ifdef APP-PLUS
    openExternal(url) { if (this.safeUrl(url)) plus.runtime.openURL(url) },
    // #endif
    async run(job) {
      if (this.busy) return
      this.busy = true
      this.error = ''
      try { await job() } catch (error) { this.error = error.message } finally { this.busy = false }
    },
    load() { return this.run(() => this.read()) },
    async read() {
      const task = await callProject('getTask', { taskId: this.id })
      const projectId = task.projectId
      const [project, members, projectTasks, submissions] = await Promise.all([
        callProject('getProject', { projectId }),
        listAll('listMembers', { projectId, includeFormer: true }),
        listAll('listProjectTasks', { projectId }),
        listAll('listSubmissions', { taskId: this.id })
      ])
      if (!this.task || this.progressNote === (this.task.progressNote || '')) this.progressNote = task.progressNote || ''
      this.task = task
      this.project = project
      this.members = members
      this.projectTasks = projectTasks
      this.submissions = submissions
    },
    mutate(method, fields = {}, applied) {
      return this.run(async () => {
        try {
          await callProject(method, { taskId: this.id, ...fields })
        } catch (error) {
          if (['VERSION_CONFLICT', 'REVIEW_CONFLICT', 'PREREQUISITES_PENDING', 'TASK_LOCKED'].includes(error.code)) {
            try { await this.read() } catch (_) { /* Keep the operation error visible. */ }
          }
          throw error
        }
        applied?.()
        await this.read()
        uni.showToast({ title: '已保存', icon: 'success' })
      })
    },
    submit() {
      const summary = this.summary.trim()
      const url = this.url.trim()
      if (!/^https?:\/\/[^\s/?#]+[^\s]*$/i.test(url)) {
        this.error = '请输入有效的 http 或 https 成果链接'
        return
      }
      if (this.submitAttempt?.summary !== summary || this.submitAttempt?.url !== url) this.submitAttempt = { summary, url, requestId: requestId() }
      return this.mutate('submitTask', this.submitAttempt, () => { this.summary = ''; this.url = ''; this.submitAttempt = null })
    },
    review(decision) {
      if (!this.activeSubmission) return
      return this.mutate('reviewSubmission', {
        submissionId: this.activeSubmission.submissionId, version: this.task.version, decision, comment: this.comment.trim()
      }, () => { this.comment = '' })
    },
    withdraw(item) {
      const fields = { submissionId: item.submissionId, version: this.task.version }
      uni.showModal({
        title: '撤回提交',
        content: '撤回后任务回到提交前的状态，当前成果仍保留在历史中。',
        success: ({ confirm }) => {
          if (confirm) this.mutate('withdrawSubmission', fields)
        }
      })
    },
    editReviewChange(action) {
      const { deliverable, acceptanceCriteria, prerequisiteIds } = this.task
      this.reviewChange = { action, reason: '', deliverable, acceptanceCriteria, prerequisiteIds: [...prerequisiteIds] }
    },
    cancelReviewChange() { this.reviewChange = null; this.reviewPreview = null },
    displayReviewValue(value) {
      if (!Array.isArray(value)) return value || '无'
      return value.map(id => this.tasksById[id]?.title || id).join('、') || '无'
    },
    reviewChangeInput() {
      const { action, reason, deliverable, acceptanceCriteria, prerequisiteIds } = this.reviewChange
      const fields = { taskId: this.id, action, reason: reason.trim() }
      if (action === 'update_review_basis') fields.changes = { deliverable, acceptanceCriteria, prerequisiteIds }
      return fields
    },
    previewReviewChange() {
      return this.run(async () => { this.reviewPreview = await callProject('previewReviewChange', this.reviewChangeInput()) })
    },
    confirmReviewChange() {
      const { revision, confirmation } = this.reviewPreview
      return this.run(async () => {
        try {
          await callProject('confirmReviewChange', { ...this.reviewChangeInput(), revision, confirmation })
        } catch (error) {
          if (error.code === 'RECHECK_PREVIEW_STALE') this.reviewPreview = null
          throw error
        }
        this.cancelReviewChange()
        await this.read()
        uni.showToast({ title: '已保存', icon: 'success' })
      })
    },
    edit() { this.plan = { ...this.task, ...dateParts(this.task.dueAt), prerequisiteIds: [...this.task.prerequisiteIds] }; this.editing = true },
    savePlan() {
      const { version, assigneeUid, deliverable, acceptanceCriteria, prerequisiteIds } = this.plan
      const dueAt = deadline(this.plan)
      const clock = dateParts(this.plan.dueAt)
      const changes = { dueAt: this.plan.date === clock.date && this.plan.time === clock.time ? this.plan.dueAt : dueAt }
      if (this.beforeStart) Object.assign(changes, { assigneeUid, deliverable, acceptanceCriteria, prerequisiteIds })
      return this.mutate('updateTaskPlan', { version, changes }, () => { this.editing = false })
    }
  }
}
</script>

<style scoped lang="scss">
@import '../workspace.scss';

.task-summary { background: $paper; background-image: linear-gradient(145deg, $mint, $paper 64%); }
.task-facts { margin: 14px 0; }
.task-facts .meta { margin: 0 0 3px; }
.task-summary .entry + .entry { margin-top: 7px; }
.link { text-decoration: none; box-sizing: border-box; }
</style>
