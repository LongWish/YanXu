<template>
  <section class="task-detail" :class="{ embedded, 'in-personal': personal, 'in-delivery': delivery }" :aria-busy="busy || uploading">
    <view class="task-detail-head">
      <view><p class="context">{{ project?.name }}</p><h1>{{ task?.title || '任务详情' }}</h1></view>
      <view class="person-line">
        <component :is="'button'" v-if="embedded && task" type="button" class="btn primary" :disabled="busy || uploading"
          @click="$emit('full', id, delivery ? displayedSubmissions[0]?.submissionId : requestedVersion)">打开任务详情</component>
        <template v-if="!embedded && task">
          <component :is="'button'" type="button" class="btn" :disabled="workspaceBusy || busy || uploading"
            @click="$emit('navigate', 'plan', task)">在工作网络中定位</component>
          <component :is="'button'" v-if="task.status !== 'draft'" type="button" class="btn" :disabled="workspaceBusy || busy || uploading"
            @click="$emit('navigate', 'delivery', task, requestedVersion || activeSubmission?.submissionId)">成果与审核</component>
        </template>
        <button class="btn" :disabled="busy" @click="load">刷新</button>
      </view>
    </view>
    <view v-if="error" class="notice" role="alert">{{ error }}</view>
    <p v-if="busy && !task" class="meta" role="status">正在读取任务…</p>
    <template v-if="task">
      <div class="task-detail-layout"><div class="task-detail-column">
      <view class="detail-card task-summary">
        <div class="row">
          <text class="section">任务要求</text>
          <div class="person-line">
            <text class="pill" :class="[task.status, {late: task.overdue}]">{{ statusLabels[task.status] }}{{ task.overdue ? ' · 逾期' : '' }}</text>
            <div v-if="!embedded && manager" class="task-management" @focusout="closeManagementOnBlur" @keydown.esc="closeManagementOnEscape">
              <component :is="'button'" ref="managementTrigger" class="wb-control is-quiet" type="button"
                :aria-expanded="managementOpen" aria-controls="task-management-actions" :disabled="workspaceBusy || busy || uploading"
                @click="toggleManagement">任务管理<i class="wb-chevron" aria-hidden="true"></i></component>
              <task-management-actions v-show="managementOpen" id="task-management-actions" class="task-management-menu"
                role="group" aria-label="任务管理操作" :task="task" :busy="workspaceBusy || busy || uploading" @action="runManagementAction" />
            </div>
          </div>
        </div>
        <dl class="task-time-summary" aria-label="任务时间">
          <div class="metric-card"><dt class="meta">计划开始</dt><dd class="entry-title">{{ task.plannedStartAt ? formatTime(task.plannedStartAt) : '未设置' }}</dd></div>
          <div class="metric-card"><dt class="meta">实际开工</dt><dd class="entry-title">{{ task.startedAt ? formatTime(task.startedAt) : '未记录' }}</dd></div>
          <div class="metric-card"><dt class="meta">截止时间</dt><dd class="entry-title">{{ task.dueAt ? formatTime(task.dueAt) : '未设置' }}</dd></div>
        </dl>
        <view v-if="!delivery" class="task-facts">
          <view class="metric-card">
            <text class="meta">执行人</text>
            <view class="person-line">
              <member-avatar :src="avatars[task.assigneeUid]" :name="people[task.assigneeUid]" :size="24" :role="roleOf(task.assigneeUid)" />
              <text class="entry-title">{{ people[task.assigneeUid] || '待分配' }}</text>
            </view>
          </view>
        </view>
        <text v-if="!delivery" class="meta">{{ task.startMode === 'automatic' ? '满足条件自动开工' : '手动开工' }} · {{ task.reviewMode === 'executor' ? '执行人确认完成' : '人工审核' }}</text>
        <view v-if="task.reviewMode !== 'executor' || task.canReview" class="reviewer-line">
          <text class="label">审核人</text>
          <view class="person-line"><avatar-stack v-if="reviewerList.length" :members="reviewerList" :max="5" :size="22" /><text class="meta">{{ reviewerList.map(m => m.nickname).join('、') || '符合条件的组长或管理员，提交人回避' }}</text></view>
        </view>
        <text v-if="task.recheck?.reason" class="notice">复核原因：{{ task.recheck.reason }}</text>
        <text class="label">交付物</text><text class="meta">{{ task.deliverable }}</text>
        <text class="label">验收要求</text><text class="meta">{{ task.acceptanceCriteria }}</text>
        <text v-if="delivery && blockingNames.length && activeSubmission" class="notice">等待 {{ blockingNames.join('、') }} 通过</text>
        <template v-if="!delivery && task.prerequisiteIds.length">
          <text class="label">前置任务</text>
          <button v-for="id in task.prerequisiteIds" :key="id" class="entry" @click="openTask(id)">{{ tasksById[id]?.title || '前置任务' }} · {{ task.blockingTaskIds.includes(id) ? '尚未通过' : (statusLabels[tasksById[id]?.status] || '查看详情') }}</button>
        </template>
        <view v-if="!delivery && task.progressNote" class="task-progress-note">
          <view class="row">
            <text class="task-progress-title">最近进展</text>
            <text v-if="task.progressUpdatedAt" class="meta task-progress-time">{{ formatTime(task.progressUpdatedAt) }}</text>
          </view>
          <text class="meta task-progress-body">{{ task.progressNote }}</text>
        </view>
        <view class="actions" v-if="!delivery && mine && task.status === 'ready' && task.startMode !== 'automatic'"><button class="btn primary" :disabled="busy" @click="mutate('startTask')">开始任务</button></view>
      </view>

      <view class="detail-card" v-if="!delivery && canWork">
        <text class="section">推进任务</text>
        <view v-if="latestReturn?.reviewComment" class="notice">
          第 {{ latestReturn.versionNo }} 版退回意见：{{ latestReturn.reviewComment }}
        </view>
        <view class="actions">
          <button class="btn" :aria-expanded="progressOpen" @click="progressOpen = !progressOpen">记录进展</button>
          <button v-if="canSubmit" class="btn primary" :aria-expanded="submitOpen" @click="submitOpen = !submitOpen">
            {{ task.status === 'changes_requested' ? '提交新版本' : '提交成果' }}
          </button>
        </view>
        <template v-if="progressOpen">
          <component :is="'label'" class="label" :for="fieldPrefix + '-progress-note'">进展说明</component>
          <component :is="'textarea'" :id="fieldPrefix + '-progress-note'" class="field" :value="progressNote" maxlength="4000"
            placeholder="记录当前完成情况" @input="progressNote = $event.target.value" />
          <view class="actions"><button class="btn" :disabled="busy || !progressNote.trim()" @click="saveProgress">保存进展</button></view>
        </template>
        <view v-if="canSubmit && submitOpen" class="submission-form">
          <component :is="'label'" class="label" :for="fieldPrefix + '-submission-summary'">成果说明</component>
          <component :is="'textarea'" :id="fieldPrefix + '-submission-summary'" class="field" :value="summary" maxlength="4000"
            placeholder="说明这版交付的内容" @input="summary = $event.target.value" />
          <text class="label">交付材料</text><p class="meta">{{ requireMaterials ? '文件或链接至少提供一项，也可以两种都交。' : '可以只交成果说明。' }}</p>
          <component :is="'label'" class="label" :for="fieldPrefix + '-submission-link'">成果链接</component>
          <component :is="'input'" :id="fieldPrefix + '-submission-link'" class="wb-input" type="text" :value="url" maxlength="2048"
            placeholder="https://…" @input="url = $event.target.value" />
          <text v-if="task.reviewMode !== 'executor' && url.trim()" class="meta">请确认审核人可以打开此链接。</text>
          <view v-for="(file, i) in files" :key="file.uploadId" class="attach-row">
            <text class="meta">{{ file.name }} · {{ formatBytes(file.size) }}</text>
            <button class="btn" :disabled="busy" @click="files.splice(i, 1)">移除</button>
          </view>
          <view class="actions">
            <!-- #ifdef H5 -->
            <component :is="'label'" class="btn attachment-picker" :class="{ 'is-disabled': busy || uploading }">
              <span>{{ uploading ? '上传中…' : '＋ 添加附件' }}</span>
              <component :is="'input'" :id="fieldPrefix + '-attachment-picker'" type="file" multiple
                :disabled="busy || uploading" @change="pickFiles" />
            </component>
            <!-- #endif -->
            <!-- #ifndef H5 -->
            <button class="btn" :disabled="busy || uploading" @click="pickFiles">{{ uploading ? '上传中…' : '＋ 添加附件' }}</button>
            <!-- #endif -->
            <button class="btn primary" :disabled="busy || uploading || !summary.trim() || !canSubmitNow" @click="submit">
              {{ task.reviewMode === 'executor' ? '提交并确认完成' : (task.status === 'changes_requested' ? '提交修订版' : '提交审核') }}
            </button>
          </view>
        </view>
        <p v-if="!canSubmit" class="notice">等待 {{ blockingNames.join('、') }} 通过后可提交成果。</p>
      </view>

      </div>
      <view class="detail-card task-detail-column">
        <view class="row">
          <text class="section">{{ delivery ? '成果' : '成果版本' }}</text>
          <button v-if="delivery && submissions.length > 1" class="btn" :aria-expanded="historyOpen" @click="historyOpen = !historyOpen">历史版本</button>
        </view>
        <view v-if="delivery && historyOpen" class="version-picker" aria-label="选择成果版本">
          <button v-for="version in submissions" :key="version.submissionId" class="btn" :aria-pressed="displayedSubmissions[0]?.submissionId === version.submissionId"
            @click="viewVersion = version.submissionId">第 {{ version.versionNo }} 版 · {{ versionLabel(version) }}</button>
        </view>
        <view class="meta" v-if="!submissions.length">这项任务还没有提交成果。</view>
        <view v-for="item in displayedSubmissions" :key="item.submissionId" class="detail-card version-card" :class="{ focused: requestedVersion === item.submissionId }">
          <view class="row"><text class="entry-title">第 {{ item.versionNo }} 版</text><text class="pill">{{ versionLabel(item) }}{{ !delivery && requestedVersion === item.submissionId ? ' · 来自消息' : '' }}</text></view>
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
            <view v-if="removal?.submissionId === item.submissionId && removal.attachmentId === att.attachmentId" class="detail-card">
              <component :is="'input'" :id="fieldPrefix + '-attachment-removal-reason'" class="wb-input" type="text" :value="removal.reason"
                aria-label="移除附件原因" maxlength="4000" placeholder="填写移除原因" @input="removal.reason = $event.target.value" />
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
            <button v-if="safeUrl(item.url)" class="btn" @click="copy(item.url)">复制成果链接</button>
          </view>
          <view v-if="!delivery && activeSubmission?.submissionId === item.submissionId && item.submittedBy === uid && item.reviewStatus === 'pending'" class="actions">
            <button class="btn" :disabled="busy" @click="withdraw(item)">撤回当前提交</button>
          </view>
          <template v-if="activeSubmission?.submissionId === item.submissionId && manager">
            <template v-if="task.canReview">
              <h3 class="label">{{ task.status === 'recheck' ? '复核当前版本' : '审核当前版本' }}</h3>
              <component :is="'label'" class="label" :for="fieldPrefix + '-review-comment'">审核意见（退回时必填）</component>
              <component :is="'textarea'" :id="fieldPrefix + '-review-comment'" class="field" :value="comment" maxlength="4000"
                placeholder="填写审核意见" @input="comment = $event.target.value" />
              <view class="actions">
                <button class="btn primary" :disabled="busy" @click="review('approve')">{{ task.status === 'recheck' ? '复核通过 · 沿用原成果' : '审核通过' }}</button>
                <button class="btn" :disabled="busy || !comment.trim()" @click="review('return')">退回修改</button>
              </view>
            </template>
            <text v-else-if="item.completionMode !== 'executor' && (!delivery || !blockingNames.length)" class="meta">{{ reviewerNotice(item) }}</text>
          </template>
          <view v-if="!delivery && activeSubmission?.submissionId === item.submissionId && mine && task.canConfirmRecheck" class="actions">
            <button class="btn primary" :disabled="busy" @click="confirmRecheck">确认复核通过</button>
          </view>
        </view>
      </view>
      </div>
    </template>
    <workbench-confirm ref="confirmation" />
  </section>
</template>

<script>
import { callProject, listAll, formatTime, requestId, statusLabels, memberDirectory } from '@/services/project.js'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import AvatarStack from '@/components/member-avatar/avatar-stack.vue'
import WorkbenchConfirm from '@/components/workbench-confirm/workbench-confirm.vue'
import TaskManagementActions from '@/components/task-management-actions/task-management-actions.vue'

export default {
  components: { MemberAvatar, AvatarStack, WorkbenchConfirm, TaskManagementActions },
  props: {
    id: { type: String, required: true },
    requestedVersion: { type: String, default: '' },
    uid: { type: String, required: true },
    revision: Number,
    embedded: Boolean,
    personal: Boolean,
    delivery: Boolean,
    workspaceBusy: Boolean
  },
  emits: ['open', 'changed', 'full', 'navigate', 'manage'],
  data() {
    return {
      removal: null, project: null, task: null, members: [], projectTasks: [], submissions: [],
      statusLabels, reviewLabels: { pending: '待审核', approved: '已通过', returned: '已退回', withdrawn: '已撤回' },
      busy: false, error: '', progressNote: '', summary: '', url: '', comment: '', submitAttempt: null,
      files: [], uploading: false, progressOpen: false, submitOpen: false, historyOpen: false, viewVersion: '', managementOpen: false
    }
  },
  computed: {
    fieldPrefix() { return this.personal ? 'personal-task' : this.delivery ? 'delivery-task' : 'task' },
    people() {
      return Object.fromEntries(this.members.map(member => [
        member.uid, member.nickname + (['left', 'removed'].includes(member.status) ? '（已离组）' : '')
      ]))
    },
    directory() { return memberDirectory(this.members) },
    avatars() { return this.directory.avatars },
    memberById() { return this.directory.byUid },
    reviewerList() {
      const ids = this.task?.effectiveReviewerUids ?? this.task?.reviewerUids ?? (this.task?.reviewerUid ? [this.task.reviewerUid] : [])
      return ids.map(uid => ({
        uid,
        nickname: this.people[uid] || '项目成员',
        avatar: this.avatars[uid],
        role: this.memberById[uid]?.role
      }))
    },
    tasksById() { return Object.fromEntries(this.projectTasks.map(task => [task.taskId, task])) },
    mine() { return this.uid === this.task?.assigneeUid },
    manager() { return ['owner', 'admin'].includes(this.project?.role) },
    requireMaterials() { return this.task?.requireDeliveryMaterials !== false },
    canSubmitNow() {
      const hasUrl = this.url.trim().length > 0
      const hasFiles = this.files.length > 0
      return this.requireMaterials ? (hasUrl || hasFiles) : true
    },
    canWork() { return this.mine && ['in_progress', 'changes_requested'].includes(this.task?.status) },
    canSubmit() { return this.canWork && !this.task.blockingTaskIds?.length },
    latestReturn() {
      if (this.task?.status !== 'changes_requested') return null
      return this.submissions.reduce((latest, item) =>
        item.reviewStatus === 'returned' && (!latest || item.versionNo > latest.versionNo) ? item : latest, null)
    },
    activeSubmission() { return ['pending_review', 'recheck'].includes(this.task?.status) ? this.submissions.find(item => item.submissionId === this.task.currentSubmissionId) : null },
    blockingNames() {
      return (this.task?.blockingTaskIds ?? []).map(id => '「' + (this.tasksById[id]?.title || '前置任务') + '」')
    },
    displayedSubmissions() {
      if (this.delivery) {
        const id = this.viewVersion || this.requestedVersion || this.task?.currentSubmissionId
        const version = this.submissions.find(item => item.submissionId === id) ?? this.submissions[0]
        return version ? [version] : []
      }
      if (!this.requestedVersion) return this.submissions
      return [...this.submissions].sort((left, right) => Number(right.submissionId === this.requestedVersion) - Number(left.submissionId === this.requestedVersion))
    }
  },
  watch: {
    requestedVersion() { this.viewVersion = '' },
    revision(value) { if (value !== undefined) this.load() }
  },
  mounted() { this.load() },
  beforeUnmount() { this.disposed = true },
  methods: {
    formatTime,
    toggleManagement() {
      this.managementOpen = !this.managementOpen
      if (this.managementOpen) this.$refs.managementTrigger?.focus()
    },
    closeManagementOnBlur(event) {
      if (!event.currentTarget.contains(event.relatedTarget)) this.managementOpen = false
    },
    closeManagementOnEscape(event) {
      if (!this.managementOpen) return
      event.stopPropagation()
      this.$refs.managementTrigger?.focus()
      this.managementOpen = false
    },
    runManagementAction(action, task) {
      this.$refs.managementTrigger?.focus()
      this.managementOpen = false
      this.$emit('manage', action, task)
    },
    versionLabel(item) {
      if (this.task?.status === 'recheck' && this.activeSubmission?.submissionId === item.submissionId) return '待复核'
      return this.reviewLabels[item.reviewStatus] || '已提交'
    },
    reviewerNotice(item) {
      if (item.submittedBy === this.uid) return '此版本由你提交，请交由其他审核人处理。'
      if (this.blockingNames.length) return '等待 ' + this.blockingNames.join('、') + ' 通过后可复核。'
      if (this.reviewerList.length) return '由 ' + this.reviewerList.map(member => member.nickname).join('、') + ' 审核。'
      return '当前版本暂不可审核。'
    },
    saveProgress() {
      return this.mutate('updateTaskProgress', { progressNote: this.progressNote }, () => { this.progressOpen = false })
    },
    roleOf(uid) { return this.memberById[uid]?.role || '' },
    openTask(id) { this.$emit('open', id) },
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
      const project = await callProject('getProject', { projectId })
      const [members, projectTasks, submissions] = await Promise.all([
        listAll('listMembers', { projectId, includeFormer: true }),
        listAll('listProjectTasks', { projectId, includeDrafts: ['owner', 'admin'].includes(project.role) }),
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
        this.$emit('changed', this.task.projectId)
        if (this.disposed) return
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
      return this.mutate('submitTask', this.submitAttempt, () => { this.summary = ''; this.url = ''; this.files = []; this.submitAttempt = null; this.submitOpen = false })
    },
    formatBytes(bytes) {
      if (!Number.isFinite(bytes)) return ''
      if (bytes < 1024) return bytes + ' B'
      if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
      return (bytes / 1048576).toFixed(2) + ' MB'
    },
    pickFiles(event) {
      if (this.uploading || this.busy) return
      // #ifdef H5
      const input = event.target
      const selected = Array.from(input.files || [])
      input.value = ''
      return this.uploadFiles(selected)
      // #endif
      // #ifndef H5
      uni.chooseFile({
        count: 5,
        success: res => this.uploadFiles(res.tempFiles || [])
      })
      // #endif
    },
    async uploadFiles(selected) {
      if (!selected.length) return
      if (selected.length > 5) {
        this.error = '每次最多选择 5 个文件，请重新选择。'
        return
      }
      this.uploading = true
      this.error = ''
      try {
        for (const file of selected) await this.uploadFile(file)
      } catch (error) {
        this.error = error.message
      } finally { this.uploading = false }
    },
    async uploadFile(file) {
      const fileName = file.name || '附件'
      const bytes = file.size || 0
      const contentType = file.type || 'application/octet-stream'
      const base64 = await this.readBase64(file)
      const begun = await callProject('beginAttachmentUpload', { taskId: this.id, requestId: requestId(), fileName, contentType, bytes })
      const uploaded = await callProject('uploadAttachment', { taskId: this.id, uploadId: begun.uploadId, contentBase64: base64 })
      this.files.push({ uploadId: begun.uploadId, name: uploaded.fileName || fileName, size: uploaded.bytes || bytes })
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
    async withdraw(item) {
      const confirmed = await this.$refs.confirmation.ask({ title: '撤回成果', content: '本版保留在成果历史中。', confirmText: '撤回成果' })
      if (confirmed && !this.disposed) return this.mutate('withdrawSubmission', { submissionId: item.submissionId, version: this.task.version })
    },
    confirmRecheck() {
      if (!this.activeSubmission) return
      return this.mutate('confirmTaskRecheck', { submissionId: this.activeSubmission.submissionId, version: this.task.version })
    }
  }
}
</script>

<style scoped>
.task-detail,.task-detail-column { min-width: 0; }
.task-detail-head { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; margin:16px 0; }
.task-detail-head h1 { font-size:clamp(22px,2.7vw,36px); font-weight:760; overflow-wrap:anywhere; }
.context,.meta { color:var(--muted); font-size:13px; overflow-wrap:anywhere; white-space:pre-wrap; }
.meta,.label,.section { display:block; }
.meta { margin-top:5px; }
.section { color:var(--ink); font-size:16px; font-weight:720; }
.label { margin:12px 0 5px; font-size:13px; font-weight:650; color:var(--muted); }
.task-detail-layout { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:14px; align-items:start; }
.embedded .task-detail-layout { grid-template-columns:minmax(0,1fr); }
.in-delivery .task-detail-layout { grid-template-columns:minmax(160px,.75fr) minmax(0,1.25fr); }
.in-delivery .task-detail-head { margin:0 0 12px; }
.in-delivery .version-card { border:0; padding:0; background:transparent; }
.in-delivery .version-picker { display:flex; flex-wrap:wrap; gap:6px; margin:8px 0; }
.in-delivery .version-picker [aria-pressed="true"] { border-color:var(--accent-line); background:var(--soft); }
.submission-form { margin-top:12px; padding-top:6px; border-top:1px solid var(--line); }
@container workbench (max-width:940px) { .in-delivery .task-detail-layout { grid-template-columns:minmax(0,1fr); } }
.embedded .task-detail-head h1 { font-size:22px; }
.in-personal .task-detail-head { margin: 0 0 12px; }
.in-personal .task-detail-layout { display: block; }
.in-personal .task-detail-column > .detail-card, .in-personal .task-detail-layout > .detail-card {
  margin: 0; padding: 12px 0 0; border: 0; border-top: 1px solid var(--line); border-radius: 0; background: transparent;
}
.in-personal .task-detail-column > .detail-card + .detail-card, .in-personal .task-detail-layout > .detail-card { margin-top: 12px; }
.detail-card { border:1px solid var(--line); border-radius:12px; padding:16px; background:var(--paper); min-width:0; }
.detail-card + .detail-card { margin-top:10px; }
.version-card { margin-top:10px; background:var(--raised); }
.version-card.focused { border-color:var(--accent); }
.task-summary { background:linear-gradient(155deg,var(--soft),var(--paper) 70%); }
.task-progress-note { margin-top:14px; padding-top:11px; border-top:1px solid var(--line); }
.task-progress-title { color:var(--ink); font-size:13px; font-weight:680; }
.task-progress-time { margin-top:0; font-size:12px; }
.task-progress-body { line-height:1.55; }
.row,.person-line,.attach-row,.actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.row { justify-content:space-between; }
.task-detail .actions { justify-content:flex-start; margin-top:9px; }
.task-time-summary { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%, 120px),1fr)); gap:7px; margin:11px 0; }
.task-time-summary dd { margin:3px 0 0; overflow-wrap:anywhere; }
.task-facts { margin:10px 0; }
.metric-card { border:1px solid var(--line); border-radius:8px; padding:9px 10px; background:var(--paper); }
.entry-title { font-weight:680; overflow-wrap:anywhere; }
.pill,.notice { padding:5px 8px; border-radius:6px; color:var(--accent-strong); background:var(--soft); font-size:12px; }
.notice { display:block; margin:8px 0; }
.notice[role="alert"],.pill.late { color:var(--danger); background:var(--danger-bg); }
.task-detail .btn,.task-detail .entry { display:inline-flex; align-items:center; justify-content:center; width:auto; padding:5px 10px; border:1px solid var(--line); border-radius:7px; background:var(--raised); color:var(--ink); font-size:13px; text-decoration:none; white-space:normal; }
.task-detail .btn:hover,.task-detail .entry:hover { border-color:var(--accent); }
.task-detail .btn.primary { background:var(--accent); border-color:var(--accent); color:var(--on-accent); }
.task-management { position: relative; }
.task-management > .task-management-menu {
  position: absolute;
  z-index: 4;
  inset-block-start: calc(100% + 6px);
  inset-inline-end: 0;
  display: grid;
  gap: 2px;
  width: max-content;
  min-width: 144px;
  padding: 5px;
  border: 1px solid var(--line);
  border-radius: 9px;
  background: var(--paper);
  box-shadow: 0 8px 24px var(--canvas-float-shadow);
}
.task-management-menu :deep(.wb-control) { justify-content: flex-start; width: 100%; border-color: transparent; }
.task-management-menu :deep(.is-danger) { margin-top: 3px; }
.attachment-picker { position: relative; cursor: pointer; }
.attachment-picker input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: inherit; }
.attachment-picker:focus-within { outline: 2px solid var(--accent); outline-offset: 2px; }
.attachment-picker.is-disabled { opacity: .48; cursor: not-allowed; }
.task-detail .entry { margin:3px 5px 3px 0; }
.field { display:block; box-sizing:border-box; width:100%; padding:7px 9px; border:1px solid var(--line); border-radius:7px; background:var(--raised); color:var(--ink); font-size:14px; }
textarea.field { min-height:75px; height:75px; resize:vertical; }
.attach-row { margin:6px 0; border:1px solid var(--line); border-radius:7px; padding:6px 8px; }
.attach-row .meta { flex:1; min-width:130px; }
@media (max-width:1000px) { .task-detail-layout { grid-template-columns:minmax(0,1fr); } }
</style>
