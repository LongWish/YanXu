<template>
  <view class="workbench-select" :class="'select-' + appearance">
    <!-- #ifdef H5 -->
    <button ref="trigger" type="button" class="select-trigger wb-control" role="combobox" tabindex="0"
      :aria-label="label" :aria-description="selectedLabel" :aria-expanded="open" aria-haspopup="listbox" :aria-controls="listId"
      :aria-activedescendant="open ? optionId(active) : undefined" :disabled="unavailable"
      @click="toggle" @keydown="onKeydown">
      <span v-if="appearance === 'theme'" class="theme-swatch" aria-hidden="true"></span>
      <span class="select-value">{{ selectedLabel }}</span><i class="wb-chevron" aria-hidden="true"></i>
    </button>
    <Teleport to="body">
      <Transition name="select-popup">
        <div v-if="open" :id="listId" ref="menu" class="select-menu" role="listbox" :aria-label="label" :style="menuStyle">
          <div v-for="(option, index) in options" :id="optionId(index)" :key="index"
            class="select-option" :class="{ 'option-active': active === index }" role="option"
            :aria-selected="index === modelValue" @pointermove="active = index"
            @pointerdown.prevent @click="choose(index)">
            <span>{{ optionLabel(option) }}</span>
          </div>
        </div>
      </Transition>
    </Teleport>
    <!-- #endif -->
    <!-- #ifndef H5 -->
    <picker :range="options" :range-key="labelKey || undefined" :value="modelValue" :disabled="unavailable" @change="choose(Number($event.detail.value))">
      <view class="select-trigger wb-control" :class="{ 'is-disabled': unavailable }">
        <span v-if="appearance === 'theme'" class="theme-swatch" aria-hidden="true"></span>
        <span class="select-value">{{ selectedLabel }}</span><i class="wb-chevron" aria-hidden="true"></i>
      </view>
    </picker>
    <!-- #endif -->
  </view>
</template>

<script>
let selectCount = 0

export default {
  props: {
    options: { type: Array, required: true },
    modelValue: { type: Number, default: 0 },
    label: { type: String, required: true },
    labelKey: { type: String, default: '' },
    placeholder: { type: String, default: '请选择' },
    disabled: Boolean,
    appearance: { type: String, default: 'field' }
  },
  emits: ['update:modelValue'],
  data() {
    return { open: false, active: 0, listId: 'yx-select-' + ++selectCount, menuStyle: {} }
  },
  computed: {
    selectedLabel() { return this.optionLabel(this.options[this.modelValue]) || this.placeholder },
    unavailable() { return this.disabled || !this.options.length }
  },
  watch: {
    unavailable(value) { if (value) this.close() }
  },
  beforeUnmount() { this.close() },
  methods: {
    optionLabel(option) { return this.labelKey ? option?.[this.labelKey] : option },
    optionId(index) { return this.listId + '-' + index },
    choose(index) {
      if (this.unavailable || index < 0 || index >= this.options.length) return
      this.$emit('update:modelValue', index)
      this.close()
    },
    close() {
      this.open = false
      // #ifdef H5
      document.removeEventListener('pointerdown', this.onOutside, true)
      window.removeEventListener('resize', this.placeMenu)
      window.removeEventListener('scroll', this.placeMenu, true)
      // #endif
    },
    // #ifdef H5
    triggerElement() { return this.$refs.trigger?.$el || this.$refs.trigger },
    toggle() {
      if (this.open) return this.close()
      this.show()
    },
    show() {
      if (this.unavailable) return
      this.active = Math.min(this.options.length - 1, Math.max(0, this.modelValue))
      this.placeMenu()
      this.open = true
      document.addEventListener('pointerdown', this.onOutside, true)
      window.addEventListener('resize', this.placeMenu)
      window.addEventListener('scroll', this.placeMenu, true)
      this.$nextTick(this.revealActive)
    },
    placeMenu() {
      const trigger = this.triggerElement()
      if (!trigger) return
      const { left, top, bottom, width } = trigger.getBoundingClientRect()
      if (bottom < 0 || top > window.innerHeight) return this.close()
      const spaceBelow = window.innerHeight - bottom - 16
      const spaceAbove = top - 16
      const requiredHeight = Math.min(260, 10 + this.options.length * 35)
      const above = requiredHeight > spaceBelow && spaceAbove > spaceBelow
      const menuWidth = Math.min(Math.max(width, 158), window.innerWidth - 16)
      this.menuStyle = {
        left: Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8)) + 'px',
        width: menuWidth + 'px',
        top: above ? 'auto' : bottom + 6 + 'px',
        bottom: above ? window.innerHeight - top + 6 + 'px' : 'auto',
        maxHeight: Math.max(40, Math.min(260, above ? spaceAbove : spaceBelow)) + 'px',
        transformOrigin: above ? 'bottom' : 'top'
      }
    },
    onOutside(event) {
      if (!this.triggerElement()?.contains(event.target) && !this.$refs.menu?.contains(event.target)) this.close()
    },
    revealActive() {
      const menu = this.$refs.menu
      const option = menu?.children[this.active]
      if (!option) return
      if (option.offsetTop < menu.scrollTop) menu.scrollTop = option.offsetTop
      if (option.offsetTop + option.offsetHeight > menu.scrollTop + menu.clientHeight) {
        menu.scrollTop = option.offsetTop + option.offsetHeight - menu.clientHeight
      }
    },
    onKeydown(event) {
      if (event.key === 'Tab') return this.close()
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape'].includes(event.key)) return
      if (event.key === 'Escape' && !this.open) return
      event.preventDefault()
      event.stopPropagation()
      if (!this.open) return this.show()
      if (event.key === 'Escape') return this.close()
      if (event.key === 'Enter' || event.key === ' ') return this.choose(this.active)
      const last = this.options.length - 1
      if (event.key === 'Home') this.active = 0
      if (event.key === 'End') this.active = last
      if (event.key === 'ArrowDown') this.active = Math.min(last, this.active + 1)
      if (event.key === 'ArrowUp') this.active = Math.max(0, this.active - 1)
      this.revealActive()
    },
    // #endif
  }
}
</script>

<style scoped>
.workbench-select { min-width: 0; }
.workbench-select .select-trigger {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-height: var(--workbench-control-height, 34px);
  padding: 5px 10px;
  font-weight: 550;
  text-align: left;
}
.select-value { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.select-theme .select-trigger { border-radius: 20px; font-weight: 650; }
.select-compact .select-trigger { min-height: 28px; padding: 3px 8px; }
.theme-swatch { width: 12px; height: 12px; flex: 0 0 12px; border: 1px solid var(--accent-line); border-radius: 50%; background: linear-gradient(135deg,var(--soft),var(--accent)); }

.select-menu {
  position: fixed;
  z-index: 1000;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 4px;
  border: 1px solid var(--accent-border);
  border-radius: 9px;
  background: var(--paper);
  color: var(--ink);
  font: 13px/1.4 "Geist", "Inter", "Microsoft YaHei UI", sans-serif;
  box-shadow: 0 9px 25px var(--canvas-float-shadow);
}
.select-option { position: relative; display: flex; align-items: center; min-height: 34px; padding: 6px 24px 6px 9px; border-radius: 5px; cursor: pointer; overflow-wrap: anywhere; }
.select-option[aria-selected="true"] { color: var(--accent-strong); font-weight: 670; }
.select-option[aria-selected="true"]::after {
  content: ""; position: absolute; right: 13px; width: 5px; height: 9px;
  border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg);
}
.select-option.option-active { background: var(--soft); color: var(--accent-strong); }
.select-popup-enter-active, .select-popup-leave-active { transition: opacity .15s ease, transform .18s cubic-bezier(.2,.75,.25,1); }
.select-popup-enter-from, .select-popup-leave-to { opacity: 0; transform: scaleY(.94); }
@media (prefers-reduced-motion: reduce) {
  .select-popup-enter-active, .select-popup-leave-active { transition: none; }
}
</style>
