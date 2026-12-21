<template>
  <view v-if="project" class="invite-scrim" @click.self="close" @keydown.esc.stop.prevent="close">
    <section ref="dialog" class="invite-dialog" role="dialog" aria-modal="true" aria-labelledby="invite-dialog-title" tabindex="-1" @keydown.tab="trapFocus">
      <header class="invite-header">
        <div><p class="muted small">{{ project.name }}</p><h2 id="invite-dialog-title">管理邀请码</h2></div>
        <button class="wb-control is-quiet" :disabled="busy" @click="close">关闭</button>
      </header>
      <p class="muted small">组员可在「个人工作台 → 我的项目」输入邀请码，邀请码可供多人使用，有效期为 7 天。</p>
      <section v-if="current" class="invite-result" aria-label="本次会话生成的邀请码">
        <div><p class="muted small">本次会话生成的邀请码</p><text class="invite-code" selectable>{{ current.code }}</text>
          <p class="muted small">有效至 {{ formatTime(current.expiresAt) }} · 北京时间</p></div>
        <button class="wb-control" :disabled="busy" @click="copy">复制邀请码</button>
      </section>
      <p v-if="copyNote" class="small" role="status">{{ copyNote }}</p>
      <p v-if="error" class="invite-error" role="alert">{{ error }}</p>
      <p v-if="!current || replacing" class="invite-warning">生成新码会立即替换此前的邀请码，已加入的组员可以继续参与项目。</p>
      <footer class="invite-actions">
        <button v-if="current && !replacing" class="wb-control" @click="replacing = true; error = ''; copyNote = ''">更换邀请码</button>
        <template v-else>
          <button class="wb-control is-quiet" :disabled="busy" @click="cancelReplace">取消</button>
          <button class="primary" :disabled="busy" @click="generate">{{ busy ? '正在生成…' : current ? '确认更换' : '生成邀请码' }}</button>
        </template>
      </footer>
    </section>
  </view>
</template>

<script>
import { callProject, formatTime } from '@/services/project.js'

export default {
  props: { project: Object },
  emits: ['close', 'generated'],
  data() {
    return { issued: {}, busy: false, error: '', copyNote: '', replacing: false, previousFocus: null }
  },
  computed: {
    current() {
      const value = this.issued[this.project?.projectId]
      return value?.expiresAt > Date.now() ? value : null
    }
  },
  watch: {
    project(value) {
      this.error = ''
      this.copyNote = ''
      this.replacing = false
      if (!value) return
      // #ifdef H5
      this.previousFocus = document.activeElement
      this.$nextTick(() => this.$refs.dialog?.focus())
      // #endif
    }
  },
  methods: {
    formatTime,
    close() {
      if (this.busy) return
      this.$emit('close')
      // #ifdef H5
      this.previousFocus?.focus?.()
      // #endif
    },
    cancelReplace() {
      if (!this.replacing) return this.close()
      this.replacing = false
      this.error = ''
    },
    async generate() {
      if (this.busy || !this.project || this.project.role !== 'owner' || this.project.workflow?.preset === 'personal') return
      const projectId = this.project.projectId
      this.busy = true
      this.error = ''
      this.copyNote = ''
      try {
        const result = await callProject('rotateInvite', { projectId })
        this.issued[projectId] = result
        this.$emit('generated', projectId)
        this.replacing = false
      } catch (error) { this.error = error.message }
      finally { this.busy = false }
    },
    copy() {
      if (!this.current?.code) return
      uni.setClipboardData({
        data: this.current.code,
        showToast: false,
        success: () => { this.copyNote = '已复制邀请码。' },
        fail: () => { this.copyNote = '无法自动复制，可以选中邀请码后手动复制。' }
      })
    },
    trapFocus(event) {
      // #ifdef H5
      const buttons = [...this.$refs.dialog.querySelectorAll('button:not([disabled]),uni-button:not([disabled])')]
      const first = buttons[0]
      const last = buttons.at(-1)
      if (!first) { event.preventDefault(); return }
      const active = document.activeElement
      if (event.shiftKey && (active === first || active === this.$refs.dialog)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus() }
      // #endif
    }
  }
}
</script>

<style scoped>
.invite-scrim { position: fixed; inset: 0; z-index: 31; display: grid; place-items: center; padding: 15px; background: #0e101768; }
.invite-dialog {
  width: min(100%, 480px); max-height: 90dvh; overflow: auto; padding: 20px;
  border: 1px solid var(--accent-border); border-radius: 14px; background: var(--paper);
  box-shadow: 0 19px 52px var(--canvas-float-shadow); color: var(--ink);
  animation: invite-in .16s ease-out both;
}
.invite-dialog:focus { outline: none; }
.invite-header, .invite-result { display: flex; align-items: center; justify-content: space-between; gap: 8px 13px; flex-wrap: wrap; }
.invite-header { margin-bottom: 10px; }
.invite-header h2 { font-size: 21px; line-height: 1.3; overflow-wrap: anywhere; }
.invite-result { margin: 14px 0 7px; padding: 12px; border: 1px solid var(--accent-border); border-radius: 9px; background: var(--raised); }
.invite-code { display: block; margin: 3px 0; font: 680 clamp(15px, 4.3vw, 21px)/1.5 "IBM Plex Mono", Consolas, monospace; letter-spacing: .035em; overflow-wrap: anywhere; color: var(--accent-strong); }
.invite-warning, .invite-error { padding: 8px 10px; margin-top: 12px; border-radius: 7px; font-size: 13px; }
.invite-warning { background: var(--soft); }
.invite-error { background: var(--danger-bg); color: var(--danger); }
.invite-actions { display: flex; justify-content: flex-end; gap: 7px; margin-top: 14px; }
@keyframes invite-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .invite-dialog { animation: none; } }
</style>
