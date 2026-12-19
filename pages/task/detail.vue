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
          <view class="metric-card assignee-card">
            <text class="meta">负责人</text>
            <view class="person-line">
              <member-avatar :src="avatars[task.assigneeUid]" :name="people[task.assigneeUid]" :size="24" :role="roleOf(task.assigneeUid)" />
              <text class="entry-title">{{ people[task.assigneeUid] || '项目成员' }}</text>
            </view>
          </view>
          <view class="metric-card"><text class="meta">截止时间</text><text class="entry-title">{{ formatTime(task.dueAt) }}</text></view>
        </view>
        <text v-if="task.plannedStartAt" class="meta">计划开始 {{ formatTime(task.plannedStartAt) }}</text>
        <text class="meta">{{ task.startMode === 'automatic' ? '满足条件自动开工' : '手动开工' }} · {{ task.reviewMode === 'executor' ? '执行人确认完成' : '人工审核' }}</text>
        <view v-if="reviewerList.length && task.reviewMode !== 'executor'" class="reviewer-line">
          <text class="label">审核人</text>
          <view class="person-line"><avatar-stack :members="reviewerList" :max="5" :size="22" /><text class="meta">{{ reviewerList.map(m => m.nickname).join('、') }}</text></view>
        </view>
        <text v-if="task.recheck?.reason" class="notice">复核原因：{{ task.recheck.reason }}</text>
        <text class="label">交付物</text><text class="meta">{{ task.deliverable }}</text>
        <text class="label">验收要求</text><text class="meta">{{ task.acceptanceCriteria }}</text>
        <template v-if="task.prerequisiteIds.length">
          <text class="label">前置任务</text>
          <button v-for="id in task.prerequisiteIds" :key="id" class="entry" @click="openTask(id)">{{ tasksById[id]?.title || '前置任务' }} · {{ task.blockingTaskIds.includes(id) ? '尚未通过' : (statusLabels[tasksById[id]?.status] || '查看详情') }}</button>
        </template>
        <text v-if="task.progressNote" class="meta">最近进展 {{ task.progressNote }}</text>
        <view class="actions" v-if="mine && task.status === 'ready' && task.startMode !== 'automatic'"><button class="btn primary" :disabled="busy" @click="mutate('startTask')">开始任务</button></view>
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
        <text class="label">成果链接{{ requireMaterials ? '' : '（选填）' }}</text><input class="field" v-model="url" maxlength="2048" placeholder="https://…" />
        <text class="meta">请确认组长或管理员可以打开此链接。</text>
        <text class="label">附件{{ requireMaterials ? '（链接或附件至少一项）' : '（选填）' }}</text>
        <view class="actions"><button class="btn" :disabled="busy || uploading" @click="pickFiles">{{ uploading ? '上传中…' : '＋ 添加附件' }}</button></view>
        <view v-for="(file, i) in files" :key="file.uploadId" class="attach-row">
          <text class="meta">{{ file.name }} · {{ formatBytes(file.size) }}</text>
          <button class="btn" :disabled="busy" @click="files.splice(i, 1)">移除</button>
        </view>
        <view class="actions"><button class="btn primary" :disabled="busy || !summary.trim() || !canSubmitNow" @click="submit">{{ task.reviewMode === 'executor' ? '提交并确认完成' : (task.status === 'changes_requested' ? '提交修订版' : '提交审核') }}</button></view>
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

      <view class="panel">
        <text class="section">成果版本</text>
        <view class="meta" v-if="!submissions.length">暂无提交</view>
        <view v-for="item in orderedSubmissions" :key="item.submissionId" class="panel">
          <view class="row"><text class="entry-title">第 {{ item.versionNo }} 版</text><text class="pill">{{ reviewLabels[item.reviewStatus] }}{{ requestedVersion === item.submissionId ? ' · 来自消息' : '' }}</text></view>
          <view class="person-line"><member-avatar :src="avatars[item.submittedBy]" :name="people[item.submittedBy]" :size="20" /><text class="meta">{{ people[item.submittedBy] || '项目成员' }} · {{ formatTime(item.submittedAt) }} · 当时截止 {{ formatTime(item.dueAtAtSubmission) }}</text></view>
          <text class="meta">{{ item.summary }}</text>
          <text v-if="item.reviewComment" class="meta">审核意见 {{ item.reviewComment }}</text>
          <view v-for="att in item.attachments || []" :key="att.attachmentId">
            <view v-if="!att.removedAt" class="attach-row">
              <text class="meta">{{ att.fileName }} · {{ formatBytes(att.bytes) }}</text>
              <button class="btn" :disabled="busy" @click="downloadAttachment(item, att)">下载</button>
              <button v-if="project?.role === 'owner'" class="btn" :disabled="busy" @click="removal = { submissionId: item.submissionId, attachmentId: att.attachmentId, reason: '' }">移除附件</button>
            </view>
            <text v-else class="meta">附件已移除</text>
            <view v-if="removal?.submissionId === item.submissionId && removal.attachmentId === att.attachmentId" class="panel">
              <input v-model="removal.reason" class="field" maxlength="4000" placeholder="填写移除原因" />
              <view class="actions">
                <button class="btn" :disabled="busy" @click="removal = null">取消</button>
                <button class="btn" :disabled="busy || !removal.reason.trim()" @click="removeAttachment">确认移除</button>
              </view>
            </view>
          </view>
          <view v-for="(entry, index) in item.reviewHistory || []" :key="index" class="meta">
            {{ formatTime(entry.at || entry.reviewedAt) }} {{ entry.reason || entry.comment || entry.reviewComment || '成果处理记录' }}
          </view>
          <text v-if="item.completionMode === 'executor' && item.confirmedAt" class="meta">执行人 {{ people[item.confirmedBy] || '项目成员' }} 已于 {{ formatTime(item.confirmedAt) }} 确认完成</text>
          <text v-if="item.reviewedBy" class="meta">审核人 {{ people[item.reviewedBy] || '项目成员' }} · {{ formatTime(item.reviewedAt) }}</text>
          <view class="actions">
            <!-- #ifdef H5 -->
            <a class="btn link" :href="safeUrl(item.url)" target="_blank" rel="noopener noreferrer" v-if="safeUrl(item.url)">打开成果</a>
            <!-- #endif -->
            <!-- #ifdef APP-PLUS -->
            <button v-if="safeUrl(item.url)" class="btn" @click="openExternal(item.url)">打开成果</button>
            <!-- #endif -->
            <button class="btn" @click="copy(item.url)">复制成果链接</button>
          </view>
          <view v-if="activeSubmission?.submissionId === item.submissionId && item.submittedBy === uid && item.reviewStatus === 'pending'" class="actions">
            <button class="btn" :disabled="busy" @click="withdraw(item)">撤回当前提交</button>
          </view>
          <template v-if="activeSubmission?.submissionId === item.submissionId && manager">
            <template v-if="task.canReview ?? (item.submittedBy !== uid && task.status === 'pending_review')">
              <text class="label">审核意见（退回时必填）</text>
              <textarea class="field" v-model="comment" maxlength="4000" placeholder="填写审核意见" />
              <view class="actions">
                <button class="btn primary" :disabled="busy" @click="review('approve')">{{ task.status === 'recheck' ? '复核通过 · 沿用原成果' : '审核通过' }}</button>
                <button class="btn" :disabled="busy || !comment.trim()" @click="review('return')">退回修改</button>
              </view>
            </template>
            <text v-else class="meta">{{ item.submittedBy === uid ? '本人提交需回避审核' : '当前尚不可由你审核，请确认审核名单及前置任务。' }}</text>
          </template>
          <view v-if="activeSubmission?.submissionId === item.submissionId && mine && task.canConfirmRecheck" class="actions">
            <button class="btn primary" :disabled="busy" @click="confirmRecheck">确认复核通过</button>
          </view>
        </view>
      </view>
    </template>
  </view></view>
</template>

<script>
import { callProject, listAll, dateParts, deadline, formatTime, requestId, statusLabels, taskUrl, memberDirectory } from '@/services/project.js'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import AvatarStack from '@/components/member-avatar/avatar-stack.vue'

export default {
  components: { MemberAvatar, AvatarStack },
  data() {
    return {
      removal: null, id: '', requestedVersion: '', uid: '', project: null, task: null, members: [], projectTasks: [], submissions: [],
      statusLabels, reviewLabels: { pending: '待审核', approved: '已通过', returned: '已退回', withdrawn: '已撤回' },
      busy: false, error: '', progressNote: '', summary: '', url: '', comment: '', submitAttempt: null, editing: false, plan: null,
      files: [], uploading: false
    }
  },
  computed: {
    activeMembers() { return this.members.filter(member => !member.status || member.status === 'active') },
    people() {
      return Object.fromEntries(this.members.map(member => [
        member.uid, member.nickname + (['left', 'removed'].includes(member.status) ? '（已离组）' : '')
      ]))
    },
    directory() { return memberDirectory(this.members) },
    avatars() { return this.directory.avatars },
    memberById() { return this.directory.byUid },
    reviewerList() {
      const ids = this.task?.reviewerUids || (this.task?.reviewerUid ? [this.task.reviewerUid] : [])
      return ids.map(uid => ({
        uid,
        nickname: this.people[uid] || '项目成员',
        avatar: this.avatars[uid],
        role: this.memberById[uid]?.role
      }))
    },
    tasksById() { return Object.fromEntries(this.projectTasks.map(task => [task.taskId, task])) },
    otherTasks() { return this.projectTasks.filter(task => task.taskId !== this.id) },
    mine() { return this.uid === this.task?.assigneeUid },
    manager() { return ['owner', 'admin'].includes(this.project?.role) },
    requireMaterials() { return this.task?.requireDeliveryMaterials !== false },
    canSubmitNow() {
      const hasUrl = this.url.trim().length > 0
      const hasFiles = this.files.length > 0
      return this.requireMaterials ? (hasUrl || hasFiles) : true
    },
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
    roleOf(uid) { return this.memberById[uid]?.role || '' },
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
          if (['VERSION_CONFLICT', 'REVIEW_CONFLICT', 'PREREQUISITES_PENDING', 'START_TIME_PENDING', 'TASK_LOCKED'].includes(error.code)) {
            try { await this.read() } catch (_) { /* Keep the operation error visible. */ }
          }
          throw error
        }
        applied?.()
        await this.read()
        uni.showToast({ title: '已保存', icon: 'success' })
      })
    },
    removeAttachment() {
      const { submissionId, attachmentId, reason } = this.removal
      return this.mutate('removeSubmissionAttachment', { submissionId, attachmentId, reason: reason.trim() }, () => { this.removal = null })
    },
    submit() {
      const summary = this.summary.trim()
      const url = this.url.trim()
      if (url && !/^https?:\/\/[^\s/?#]+[^\s]*$/i.test(url)) {
        this.error = '请输入有效的 http 或 https 成果链接'
        return
      }
      if (this.requireMaterials && !url && !this.files.length) {
        this.error = '请至少提供一个附件或有效的成果链接'
        return
      }
      const uploadIds = this.files.map(file => file.uploadId)
      if (this.submitAttempt?.summary !== summary || (this.submitAttempt?.url || '') !== url ||
          JSON.stringify(this.submitAttempt?.uploadIds) !== JSON.stringify(uploadIds)) {
        this.submitAttempt = { summary, uploadIds, requestId: requestId() }
        if (url) this.submitAttempt.url = url
      }
      return this.mutate('submitTask', this.submitAttempt, () => { this.summary = ''; this.url = ''; this.files = []; this.submitAttempt = null })
    },
    formatBytes(bytes) {
      if (!Number.isFinite(bytes)) return ''
      if (bytes < 1024) return bytes + ' B'
      if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
      return (bytes / 1048576).toFixed(2) + ' MB'
    },
    pickFiles() {
      if (this.uploading) return
      uni.chooseFile({
        count: 5,
        success: async res => {
          for (const file of res.tempFiles || []) {
            await this.uploadFile(file)
          }
        }
      })
    },
    async uploadFile(file) {
      this.uploading = true
      this.error = ''
      try {
        const fileName = file.name || '附件'
        const bytes = file.size || 0
        const contentType = file.type || 'application/octet-stream'
        const begun = await callProject('beginAttachmentUpload', { taskId: this.id, requestId: requestId(), fileName, contentType, bytes })
        const base64 = await this.readBase64(file)
        const uploaded = await callProject('uploadAttachment', { taskId: this.id, uploadId: begun.uploadId, contentBase64: base64 })
        this.files.push({ uploadId: begun.uploadId, name: uploaded.fileName || fileName, size: uploaded.bytes || bytes })
      } catch (error) {
        this.error = error.message
      } finally {
        this.uploading = false
      }
    },
    readBase64(file) {
      return new Promise((resolve, reject) => {
        // #ifdef H5
        const source = file.file || file
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] || '')
        reader.onerror = () => reject(new Error('读取文件失败'))
        reader.readAsDataURL(source)
        // #endif
        // #ifndef H5
        uni.getFileSystemManager().readFile({
          filePath: file.path, encoding: 'base64',
          success: r => resolve(r.data),
          fail: () => reject(new Error('读取文件失败'))
        })
        // #endif
      })
    },
    async downloadAttachment(item, att) {
      try {
        const result = await callProject('downloadAttachment', { taskId: this.id, submissionId: item.submissionId, attachmentId: att.attachmentId })
        this.saveBase64(result.contentBase64, result.fileName || att.fileName || '附件', result.contentType)
      } catch (error) {
        this.error = error.message
      }
    },
    saveBase64(base64, fileName, contentType) {
      // #ifdef H5
      const binary = atob(base64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      const blob = new Blob([bytes], { type: contentType || 'application/octet-stream' })
      const link = document.createElement('a')
      link.href = URL.createObjectURL(blob)
      link.download = fileName
      document.body.appendChild(link)
      link.click()
      document.body.removeChild(link)
      URL.revokeObjectURL(link.href)
      // #endif
      // #ifndef H5
      const filePath = `${uni.env.USER_DATA_PATH}/${fileName}`
      uni.getFileSystemManager().writeFile({
        filePath, data: base64, encoding: 'base64',
        success: () => uni.openDocument({ filePath, showMenu: true, fail: () => uni.showToast({ title: '文件已保存', icon: 'none' }) }),
        fail: () => uni.showToast({ title: '保存失败', icon: 'none' })
      })
      // #endif
    },
    review(decision) {
      if (!this.activeSubmission) return
      return this.mutate('reviewSubmission', {
        submissionId: this.activeSubmission.submissionId, decision, comment: this.comment.trim(), version: this.task.version
      }, () => { this.comment = '' })
    },
    withdraw(item) {
      uni.showModal({ title: '撤回成果', content: '本版保留在成果历史中。', success: ({ confirm }) => {
        if (confirm) this.mutate('withdrawSubmission', { submissionId: item.submissionId, version: this.task.version })
      } })
    },
    confirmRecheck() {
      if (!this.activeSubmission) return
      return this.mutate('confirmTaskRecheck', { submissionId: this.activeSubmission.submissionId, version: this.task.version })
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

.task-summary { background: $paper; background-image: linear-gradient(145deg, $accent-wash, $paper 64%); }
.task-facts { margin: 14px 0; }
.task-facts .meta { margin: 0 0 3px; }
.task-summary .entry + .entry { margin-top: 7px; }
.link { text-decoration: none; box-sizing: border-box; }
.person-line { display: flex; align-items: center; gap: 7px; min-width: 0; flex-wrap: wrap; }
.person-line .meta { margin-top: 0; }
.assignee-card .entry-title { overflow-wrap: anywhere; }
.reviewer-line { margin: 12px 0 0; }
.reviewer-line .label { margin-top: 0; }
.reviewer-line .person-line { margin-top: 3px; }
.attach-row { display: flex; align-items: center; gap: 8px; padding: 7px 10px; margin-top: 7px; border: 1px solid $edge; border-radius: $radius-md; background: $surface; }
.attach-row .meta { flex: 1; min-width: 0; margin-top: 0; overflow-wrap: anywhere; }
.attach-row .btn { min-height: 34px; padding: 4px 10px; font-size: 12px; }
</style>
