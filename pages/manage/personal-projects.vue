<template>
  <div class="personal-layout personal-project-layout">
    <div class="personal-project-list">
      <section class="personal-group personal-context" aria-labelledby="personal-join-title">
        <h3 id="personal-join-title">用邀请码加入项目</h3>
        <div class="personal-join">
          <div id="personal-join-code" class="personal-join-field">
            <!-- #ifdef H5 -->
            <component :is="'input'" id="personal-project-invite-code" ref="joinCode" class="wb-input" type="text" :value="code" :disabled="joining"
              aria-label="项目邀请码" placeholder="输入组长发来的邀请码" autocomplete="off" maxlength="128"
              @input="code = $event.target.value" @keydown.enter.prevent="join" />
            <!-- #endif -->
            <!-- #ifndef H5 -->
            <input v-model="code" class="wb-input" :focus="focusCode" :disabled="joining"
              aria-label="项目邀请码" placeholder="输入组长发来的邀请码" maxlength="128" @blur="focusCode = false" @confirm="join" />
            <!-- #endif -->
          </div>
          <button class="primary" :disabled="joining || !code.trim()" @click="join">{{ joining ? '正在加入…' : '加入项目' }}</button>
        </div>
        <p v-if="joinError" class="desk-error" role="alert">{{ joinError }}</p>
        <p v-if="joinNotice" class="muted small" role="status">{{ joinNotice }}</p>
      </section>
      <section class="personal-group" aria-label="已加入的项目">
        <h2>已加入的项目 <span>{{ projects.length }}</span></h2>
        <div v-if="projects.length" class="project-filters" role="group" aria-label="项目状态筛选">
          <component :is="'button'" type="button" class="wb-control" :aria-pressed="!completedOnly" :disabled="leaving" @click="completedOnly = false">进行中 <span>{{ projects.length - completedCount }}</span></component>
          <component :is="'button'" type="button" class="wb-control" :aria-pressed="completedOnly" :disabled="leaving" @click="completedOnly = true">已完成 <span>{{ completedCount }}</span></component>
        </div>
        <button v-for="item in visibleProjects" :key="item.projectId" class="personal-row" :aria-current="item.projectId === selectedId ? 'true' : 'false'" @click="inspect(item.projectId)">
          <span class="personal-row-title"><strong>{{ item.name }}</strong><small>{{ item.goal || '未填写项目目标' }}</small></span>
          <span><span class="role-label">{{ roleLabels[item.role] }}</span></span>
          <span class="personal-row-action">查看 →</span>
        </button>
        <p v-if="!projects.length" class="empty">当前没有加入的项目。</p>
        <p v-else-if="!visibleProjects.length" class="empty">{{ completedOnly ? '暂无已完成的项目。' : '暂无进行中的项目。' }}</p>
      </section>
    </div>
    <aside class="personal-details" aria-label="项目详情">
      <template v-if="selected">
        <div class="detail-title"><h2>{{ selected.name }}</h2><span class="role-label">{{ roleLabels[selected.role] }}</span></div>
        <p v-if="selected.goal" class="muted small project-goal">{{ selected.goal }}</p>
        <dl class="facts">
          <dt>项目进度</dt><dd>{{ progress ? progress.approved + ' / ' + progress.total + ' 项完成' : inspecting ? '正在读取…' : '—' }}</dd>
          <dt>项目截止</dt><dd>{{ selected.dueAt ? formatTime(selected.dueAt) : '未定截止' }}</dd>
        </dl>
        <section class="section">
          <h3>成员<span v-if="members.length"> · {{ members.length }} 人</span></h3>
          <div v-if="members.length" class="personal-member-list">
            <span v-for="member in members.slice(0, 8)" :key="member.uid" class="role-label">{{ member.nickname }} · {{ roleLabels[member.role] }}</span>
            <button v-if="members.length > 8" class="text-button" @click="$emit('open-project', selected.projectId, 'members')">查看全部成员</button>
          </div>
          <p v-else-if="inspecting" class="muted small">正在读取成员…</p>
        </section>
        <p v-if="projectError" class="desk-error" role="alert">{{ projectError }} <button class="text-button" @click="inspect(selectedId)">重试</button></p>
        <div class="personal-project-actions">
          <button class="primary" :disabled="busy || joining || leaving" @click="$emit('open-project', selected.projectId, 'plan')">打开工作网络</button>
          <button class="secondary" :disabled="leaving" @click="$emit('filter-tasks', selected.projectId, selected.completed === true)">查看我的任务</button>
          <button v-if="canInvite" class="secondary" :disabled="busy" @click="$emit('invite', selected)">管理邀请码</button>
          <button v-if="selected.role !== 'member'" class="secondary" :disabled="busy" @click="$emit('open-project', selected.projectId, 'members')">管理成员</button>
          <button v-if="selected.role !== 'owner'" class="text-button danger-text" :disabled="busy || joining || leaving" @click="confirmLeaving = true">退出项目</button>
        </div>
        <div v-if="confirmLeaving" class="leave-confirm">
          <p class="small">退出「{{ selected.name }}」后，重新加入需要有效邀请码。</p>
          <p v-if="leaveError" class="desk-error" role="alert">{{ leaveError }}</p>
          <div class="personal-project-actions">
            <button class="secondary" :disabled="leaving" @click="confirmLeaving = false; leaveError = ''">取消</button>
            <button class="danger" :disabled="leaving" @click="leave">{{ leaving ? '正在退出…' : '确认退出' }}</button>
          </div>
        </div>
      </template>
      <template v-else><h2>项目详情</h2><p class="muted small">选择一个项目查看分工和进度。</p></template>
    </aside>
  </div>
</template>

<script>
import { callProject, listAll, formatTime, roleLabels } from '@/services/project.js'

export default {
  props: { projects: { type: Array, required: true }, projectId: String, busy: Boolean },
  emits: ['joined', 'left', 'open-project', 'filter-tasks', 'invite', 'completion'],
  data() {
    return {
      roleLabels, completedOnly: false, selectedId: '', progress: null, members: [], readId: 0, inspecting: false, projectError: '',
      code: '', focusCode: false, joining: false, joinError: '', joinNotice: '',
      confirmLeaving: false, leaving: false, leaveError: ''
    }
  },
  computed: {
    completedCount() { return this.projects.filter(item => item.completed === true).length },
    visibleProjects() { return this.projects.filter(item => (item.completed === true) === this.completedOnly) },
    selected() { return this.visibleProjects.find(item => item.projectId === this.selectedId) },
    canInvite() { return this.selected?.role === 'owner' && this.selected.workflow?.preset !== 'personal' }
  },
  watch: {
    visibleProjects: {
      immediate: true,
      handler(items) {
        if (this.selected || this.leaving) return
        const next = items.find(item => item.projectId === this.projectId) || items[0]
        if (next) this.inspect(next.projectId)
        else if (this.selectedId) {
          this.readId++
          this.selectedId = ''
        }
      }
    }
  },
  methods: {
    formatTime,
    focusJoin() {
      this.focusCode = true
      // #ifdef H5
      this.$refs.joinCode?.focus()
      // #endif
    },
    async inspect(projectId, showProjectGroup = false) {
      if (this.leaving) return
      this.selectedId = projectId
      this.progress = null
      this.members = []
      this.projectError = ''
      this.confirmLeaving = false
      this.leaveError = ''
      const request = ++this.readId
      this.inspecting = true
      const results = await Promise.allSettled([
        callProject('getProjectProgress', { projectId }),
        listAll('listMembers', { projectId })
      ])
      if (request !== this.readId) return
      if (results[0].status === 'fulfilled') {
        this.progress = results[0].value
        this.$emit('completion', projectId, this.progress.completed)
      }
      if (showProjectGroup) {
        const listed = this.projects.find(item => item.projectId === projectId)
        this.completedOnly = (this.progress?.completed ?? listed?.completed) === true
      }
      if (results[1].status === 'fulfilled') this.members = results[1].value
      this.projectError = results.filter(item => item.status === 'rejected').map(item => item.reason.message).join(' · ')
      this.inspecting = false
    },
    async join(event) {
      const value = this.$refs.joinCode?.value ?? event?.detail?.value
      const typed = typeof value === 'string' ? value : this.code
      const code = typed.trim()
      if (this.joining || this.leaving || !code) return
      this.code = typed
      this.joining = true
      this.joinError = ''
      this.joinNotice = ''
      try {
        const project = await callProject('joinProject', { code })
        this.$emit('joined', project)
        this.code = ''
        this.joinNotice = project.alreadyMember ? '你已加入「' + project.name + '」。' : '已加入「' + project.name + '」。'
        await this.$nextTick()
        this.completedOnly = this.projects.some(item => item.projectId === project.projectId && item.completed === true)
        await this.inspect(project.projectId, true)
      } catch (error) {
        this.joinError = error.code === 'INVITE_INVALID' ? '邀请码无效或已过期，请向组长获取新码。' : error.message
      } finally { this.joining = false }
    },
    async leave() {
      if (!this.selected || this.selected.role === 'owner' || this.leaving || this.joining) return
      const { projectId, name } = this.selected
      this.leaving = true
      this.leaveError = ''
      try {
        await callProject('leaveProject', { projectId })
        this.readId++
        this.selectedId = ''
        this.confirmLeaving = false
        this.$emit('left', projectId)
        this.joinNotice = '已退出「' + name + '」。'
      } catch (error) {
        const tasks = error.data?.tasks?.map(task => task.title).filter(Boolean).join('、')
        this.leaveError = tasks ? error.message + ' · ' + tasks : error.message
      }
      finally { this.leaving = false }
    }
  }
}
</script>

<style scoped>
.personal-project-list { display: grid; gap: 12px; min-width: 0; }
.project-filters { display: flex; flex-wrap: wrap; gap: 6px; padding: 9px 15px; border-bottom: 1px solid var(--border-soft); }
.project-filters span { font-size: 11px; font-variant-numeric: tabular-nums; }
.personal-context { padding: 13px 15px; }
.personal-context h3 { margin-bottom: 8px; font-size: 14px; }
.personal-context .small { margin-top: 9px; }
.personal-join { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.personal-join-field { flex: 1 1 170px; min-width: 0; }
.personal-context .desk-error, .personal-details .desk-error { margin: 9px 0 0; }
.project-goal { white-space: pre-wrap; overflow-wrap: anywhere; }
.personal-member-list, .personal-project-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.personal-project-actions { margin-top: 9px; }
.leave-confirm { padding: 9px; margin-top: 12px; border-radius: 7px; background: var(--raised); }
</style>
