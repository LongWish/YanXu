<template>
  <Teleport v-if="active" to=".yx-final">
    <div class="confirm-scrim" @click.self="finish(false)" @keydown.esc.stop.prevent="finish(false)">
      <section ref="panel" class="confirm-panel" role="alertdialog" aria-modal="true" :aria-label="active.title" tabindex="-1" @keydown.tab="trap">
        <h2>{{ active.title }}</h2>
        <p>{{ active.content }}</p>
        <div class="confirm-actions">
          <component :is="'button'" ref="cancel" type="button" class="wb-control" @click="finish(false)">取消</component>
          <component :is="'button'" ref="accept" type="button" :class="active.danger ? 'danger' : 'primary'" @click="finish(true)">{{ active.confirmText || '确认' }}</component>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script>
export default {
  data() { return { active: null } },
  beforeUnmount() { this.finish(false, false) },
  methods: {
    ask(options) {
      if (this.active) return Promise.resolve(false)
      return new Promise(resolve => {
        this.previousFocus = typeof document === 'undefined' ? null : document.activeElement
        this.active = { ...options, resolve }
        this.$nextTick(() => this.$refs.cancel?.focus())
      })
    },
    finish(result, restore = true) {
      const active = this.active
      if (!active) return
      this.active = null
      const previous = this.previousFocus
      this.previousFocus = null
      this.$nextTick(() => {
        if (restore && previous?.isConnected) previous.focus()
        active.resolve(result)
      })
    },
    trap(event) {
      const target = event.shiftKey ? this.$refs.cancel : this.$refs.accept
      if (event.target !== target) return
      event.preventDefault()
      const next = event.shiftKey ? this.$refs.accept : this.$refs.cancel
      next?.focus()
    }
  }
}
</script>

<style scoped>
.confirm-scrim { position: fixed; inset: 0; z-index: 92; display: grid; place-items: center; padding: 16px; background: #0d10216b; }
.confirm-panel { width: min(440px, 100%); max-height: 90vh; overflow: auto; padding: 18px; border: 1px solid var(--accent-border); border-radius: 13px; background: linear-gradient(150deg, var(--paper), var(--raised)); box-shadow: 0 16px 50px var(--canvas-float-shadow); }
.confirm-panel h2 { font-size: 18px; }
.confirm-panel p { margin: 8px 0 15px; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--muted); }
.confirm-actions { display: flex; justify-content: flex-end; align-items: center; gap: 7px; }
</style>
