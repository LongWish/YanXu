<template>
  <div class="workbench-date" :class="{ 'date-compact': compact }">
    <component :is="'button'" :id="inputId" ref="trigger" class="date-trigger" type="button"
      :aria-label="label" :aria-description="modelValue || placeholder" aria-haspopup="dialog"
      :aria-expanded="open" :aria-controls="open ? panelId : undefined" :disabled="disabled"
      @click="open ? close(true) : show()">
      <uni-icons type="calendar" :size="17" color="var(--accent-strong)" aria-hidden="true" />
      <span :class="{ 'date-placeholder': !modelValue }">{{ modelValue || placeholder }}</span>
      <i class="wb-chevron" aria-hidden="true"></i>
    </component>
    <Teleport v-if="open" to=".yx-final">
      <section :id="panelId" ref="panel" class="date-panel" :class="{ 'date-panel-with-time': withTime }" role="dialog" aria-modal="true"
        :aria-label="label" :style="panelStyle" @keydown.stop="panelKeys">
        <div class="date-calendar">
          <header class="date-nav">
            <component :is="'button'" type="button" class="date-month-arrow" aria-label="上个月" @click="moveMonth(-1)">‹</component>
            <strong aria-live="polite">{{ monthTitle }}</strong>
            <component :is="'button'" type="button" class="date-month-arrow" aria-label="下个月" @click="moveMonth(1)">›</component>
          </header>
          <div class="date-grid">
            <span v-for="day in weekdays" :key="day" class="date-weekday" aria-hidden="true">{{ day }}</span>
            <component :is="'button'" v-for="day in days" :key="day.date" type="button" class="date-day"
              :class="{ 'outside-month': day.outside }" :data-date="day.date" :aria-label="day.label"
              :aria-current="day.date === today ? 'date' : undefined" :aria-pressed="day.date === selectedDate"
              :tabindex="day.date === cursor ? 0 : -1" @keydown="dayKeys($event, day.date)" @click="selectDate(day.date)">
              {{ day.number }}
            </component>
          </div>
        </div>
        <section v-if="withTime" class="date-time" aria-label="设置时间">
          <header>
            <strong>设置时间</strong>
            <p>北京时间 · 24 小时制</p>
          </header>
          <div v-for="part in timeParts" :key="part.key" class="date-time-part">
            <component :is="'label'" class="date-time-label" :for="panelId + '-' + part.key">{{ part.label }}</component>
            <div class="date-time-stepper">
              <component :is="'button'" class="date-time-adjust" type="button" :aria-label="part.label + '减一'" @click="stepTime(part, -1)">−</component>
              <component :is="'input'" :id="panelId + '-' + part.key" class="date-time-input" type="text" role="spinbutton"
                inputmode="numeric" maxlength="2" autocomplete="off" :value="time[part.key]"
                :aria-valuemin="0" :aria-valuemax="part.max" :aria-valuenow="validPart(part) ? Number(time[part.key]) : undefined"
                :aria-invalid="!validPart(part)" :aria-describedby="timeValid ? undefined : panelId + '-time-error'"
                @input="typeTime(part, $event)" @blur="formatPart(part)" @keydown.up.prevent="stepTime(part, 1)"
                @keydown.down.prevent="stepTime(part, -1)" @keydown.enter.prevent="applyTime" />
              <component :is="'button'" class="date-time-adjust" type="button" :aria-label="part.label + '加一'" @click="stepTime(part, 1)">+</component>
            </div>
          </div>
          <p v-if="!timeValid" :id="panelId + '-time-error'" class="date-time-error" role="status">小时填 0–23，分钟填 0–59。</p>
        </section>
        <footer class="date-actions">
          <component :is="'button'" type="button" class="wb-control is-quiet" @click="selectDate(today)">今天</component>
          <component :is="'button'" v-if="modelValue && clearable" type="button" class="wb-control is-quiet" @click="commit('')">清除</component>
          <component :is="'button'" type="button" class="wb-control date-cancel" @click="close(true)">取消</component>
          <component :is="'button'" v-if="withTime" type="button" class="primary date-apply"
            :disabled="!selectedDate || !timeValid" @click="applyTime">应用</component>
        </footer>
      </section>
    </Teleport>
  </div>
</template>

<script>
import { dateParts } from '@/services/project.js'

const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const pad = value => String(value).padStart(2, '0')
const timeParts = [{ key: 'hour', label: '小时', max: 23 }, { key: 'minute', label: '分钟', max: 59 }]
const dayLength = 86400000
const dateKey = day => day.toISOString().slice(0, 10)
const readDate = value => new Date(value + 'T00:00:00Z')
let calendarCount = 0

export default {
  props: {
    modelValue: { type: String, default: '' },
    label: { type: String, required: true },
    placeholder: { type: String, default: '选择日期' },
    inputId: String,
    withTime: Boolean,
    defaultTime: { type: String, default: '00:00' },
    compact: Boolean,
    disabled: Boolean,
    clearable: { type: Boolean, default: true }
  },
  emits: ['update:modelValue'],
  data() {
    const today = dateParts().date
    return { open: false, today, cursor: today, selectedDate: '', time: { hour: '', minute: '' }, panelStyle: {},
      weekdays, timeParts, panelId: 'workbench-calendar-' + ++calendarCount }
  },
  computed: {
    month() { return this.cursor.slice(0, 7) },
    monthTitle() { return this.month.slice(0, 4) + '年 ' + Number(this.month.slice(5)) + '月' },
    timeValid() { return this.timeParts.every(this.validPart) },
    days() {
      const first = readDate(this.month + '-01')
      const gridStart = first.getTime() - ((first.getUTCDay() + 6) % 7) * dayLength
      return Array.from({ length: 42 }, (_, index) => {
        const day = new Date(gridStart + index * dayLength)
        const date = dateKey(day)
        const number = day.getUTCDate()
        return { date, number, outside: !date.startsWith(this.month),
          label: day.getUTCFullYear() + '年' + (day.getUTCMonth() + 1) + '月' + number + '日' }
      })
    }
  },
  watch: {
    disabled(value) { if (value && this.open) this.close() }
  },
  beforeUnmount() { if (this.open) this.close() },
  methods: {
    show() {
      if (this.disabled) return
      this.today = dateParts().date
      const [date, time] = this.modelValue.split(' ')
      this.selectedDate = date
      this.cursor = date || this.today
      const [hour, minute] = (time || this.defaultTime).split(':')
      this.time = { hour, minute }
      this.open = true
      document.addEventListener('pointerdown', this.outside, true)
      window.addEventListener('resize', this.place)
      window.addEventListener('scroll', this.place, true)
      this.$nextTick(() => {
        this.place()
        this.focusDay()
      })
    },
    close(restoreFocus = false) {
      this.open = false
      document.removeEventListener('pointerdown', this.outside, true)
      window.removeEventListener('resize', this.place)
      window.removeEventListener('scroll', this.place, true)
      if (restoreFocus) this.$refs.trigger?.focus()
    },
    place() {
      const rect = this.$refs.trigger?.getBoundingClientRect()
      const panel = this.$refs.panel
      if (!rect || !panel) return
      if (rect.bottom < 0 || rect.top > window.innerHeight) return this.close()
      const width = Math.min(this.withTime && window.innerWidth >= 560 ? 510 : 320, window.innerWidth - 16)
      const below = window.innerHeight - rect.bottom - 14
      const above = rect.top - 14
      const showAbove = panel.scrollHeight + 2 > below && above > below
      this.panelStyle = {
        width: width + 'px',
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)) + 'px',
        top: showAbove ? 'auto' : rect.bottom + 6 + 'px',
        bottom: showAbove ? window.innerHeight - rect.top + 6 + 'px' : 'auto',
        maxHeight: (showAbove ? above : below) + 'px'
      }
    },
    outside(event) {
      if (!this.$refs.trigger?.contains(event.target) && !this.$refs.panel?.contains(event.target)) this.close()
    },
    commit(value) {
      this.$emit('update:modelValue', value)
      this.close(true)
    },
    validPart(part) {
      const value = this.time[part.key]
      return /^\d{1,2}$/.test(value) && Number(value) <= part.max
    },
    typeTime(part, event) {
      const field = event.target
      const value = field.value.replace(/[^0-9]/g, '').slice(0, 2)
      if (value !== field.value) field.value = value
      this.time[part.key] = value
    },
    formatPart(part) {
      if (this.validPart(part)) this.time[part.key] = pad(this.time[part.key])
    },
    stepTime(part, amount) {
      const value = Number(this.time[part.key]) + amount
      this.time[part.key] = pad(Math.max(0, Math.min(part.max, value)))
    },
    applyTime() {
      if (!this.selectedDate || !this.timeValid) return
      this.commit(this.selectedDate + ' ' + pad(this.time.hour) + ':' + pad(this.time.minute))
    },
    selectDate(date) {
      if (!this.withTime) return this.commit(date)
      this.selectedDate = date
      this.cursor = date
      this.focusDay()
    },
    focusDay() {
      this.$nextTick(() => this.$refs.panel?.querySelector(`[data-date="${this.cursor}"]`)?.focus())
    },
    moveMonth(offset) {
      const target = readDate(this.month + '-01')
      target.setUTCMonth(target.getUTCMonth() + offset)
      const month = dateKey(target).slice(0, 7)
      this.cursor = this.selectedDate.startsWith(month) ? this.selectedDate : this.today.startsWith(month) ? this.today : dateKey(target)
    },
    dayKeys(event, date) {
      const shifts = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
      if (event.key === 'PageUp' || event.key === 'PageDown') {
        event.preventDefault()
        this.moveMonth((event.key === 'PageUp' ? -1 : 1) * (event.shiftKey ? 12 : 1))
      } else if (event.key in shifts) {
        event.preventDefault()
        this.cursor = dateKey(new Date(readDate(date).getTime() + shifts[event.key] * dayLength))
      } else return
      this.focusDay()
    },
    panelKeys(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        return this.close(true)
      }
      if (event.key !== 'Tab') return
      const controls = [...event.currentTarget.querySelectorAll('button:not(:disabled), input:not(:disabled)')].filter(el => el.tabIndex >= 0)
      if (event.target !== (event.shiftKey ? controls[0] : controls.at(-1))) return
      event.preventDefault()
      const next = event.shiftKey ? controls.at(-1) : controls[0]
      next?.focus()
    }
  }
}
</script>

<style scoped>
.workbench-date { min-width: 0; }
.date-trigger {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 9px;
  width: 100%; min-height: 38px; padding: 6px 11px; border: 1px solid var(--accent-border); border-radius: 8px;
  background: var(--raised); color: var(--ink); font: inherit; font-size: 13px; text-align: left; cursor: pointer;
}
.date-trigger span { min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.date-trigger:hover, .date-trigger[aria-expanded="true"] { border-color: var(--accent-line); background: var(--soft); }
.date-trigger:disabled { opacity: .55; cursor: not-allowed; }
.date-placeholder { color: var(--muted); }
.date-compact .date-trigger { min-height: var(--workbench-control-height, 34px); padding: 4px 8px; font-size: 12px; }
.date-panel {
  position: fixed; z-index: 1000; overflow: auto; overscroll-behavior: contain; padding: 12px;
  border: 1px solid var(--accent-border); border-radius: 13px; background: var(--paper);
  box-shadow: 0 12px 32px var(--canvas-float-shadow); color: var(--ink);
}
.date-panel-with-time { display: grid; grid-template-columns: minmax(0, 1fr) 165px; column-gap: 14px; align-items: start; }
.date-nav, .date-actions { display: flex; align-items: center; gap: 6px; }
.date-nav { justify-content: space-between; padding-bottom: 8px; }
.date-nav strong { font-size: 15px; }
.date-grid { display: grid; grid-template-columns: repeat(7, minmax(0,1fr)); gap: 2px; text-align: center; }
.date-weekday { color: var(--muted); font-size: 12px; padding: 4px 0; }
.date-month-arrow, .date-day {
  display: grid; place-items: center; min-width: 0; height: 34px; padding: 0;
  border: 1px solid transparent; border-radius: 7px; background: transparent; color: var(--ink); font: inherit; cursor: pointer;
}
.date-month-arrow { width: 34px; border-color: var(--line); font-size: 23px; line-height: 1; }
.date-month-arrow:hover, .date-day:hover { background: var(--soft); }
.date-day.outside-month { color: var(--muted); }
.date-day[aria-current="date"] { border-color: var(--accent-line); color: var(--accent-strong); font-weight: 700; }
.date-day[aria-pressed="true"] { background: var(--accent); color: var(--on-accent); }
.date-day:focus-visible { outline-offset: -2px; }
.date-time {
  display: grid; gap: 12px; padding: 12px; min-width: 0;
  border: 1px solid var(--line); border-radius: 10px; background: var(--raised);
}
.date-time strong { font-size: 14px; }
.date-time header p { margin-top: 2px; color: var(--muted); font-size: 11px; }
.date-time-part { min-width: 0; }
.date-time-label { display: block; margin-bottom: 4px; color: var(--muted); font-size: 12px; }
.date-time-stepper { display: grid; grid-template-columns: 32px minmax(0, 1fr) 32px; gap: 4px; }
.date-time-adjust, .date-time-input {
  min-width: 0; width: 100%; height: 36px; padding: 0; text-align: center;
  border: 1px solid var(--accent-border); border-radius: 6px; background: var(--paper); color: var(--ink);
  font: inherit; font-size: 16px; font-variant-numeric: tabular-nums;
}
.date-time-adjust { cursor: pointer; }
.date-time-adjust:hover { background: var(--soft); }
.date-time-input { font-weight: 650; }
.date-time-input:focus { outline-offset: 0; border-color: var(--accent); }
.date-time-input[aria-invalid="true"] { border-color: var(--danger-line); }
.date-time .date-time-error { color: var(--danger); font-size: 11px; }
.date-actions { grid-column: 1 / -1; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--line); }
.date-cancel { margin-left: auto; }
.date-apply { min-height: 30px; cursor: pointer; }
@media (max-width: 559px) {
  .date-panel-with-time { grid-template-columns: minmax(0, 1fr); }
  .date-time { grid-template-columns: repeat(2, minmax(0, 1fr)); margin-top: 8px; }
  .date-time header, .date-time-error { grid-column: 1 / -1; }
}
</style>
