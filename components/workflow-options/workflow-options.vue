<template>
  <view class="workflow-options">
    <view v-for="field in fields" :key="field.key">
      <text class="option-label">{{ field.label }}</text>
      <picker v-if="field.values.length > 1" :range="field.values" range-key="label" :disabled="disabled"
        :value="Math.max(0, field.values.findIndex(option => option.value === modelValue[field.key]))" @change="change(field, $event)">
        <view class="option-control">{{ field.values.find(option => option.value === modelValue[field.key])?.label || field.values[0].label }} ⌄</view>
      </picker>
      <text v-else class="option-control">{{ field.values[0].label }}</text>
    </view>
  </view>
</template>
<script>
const startOptions = [{ value: 'manual', label: '手动开工' }, { value: 'automatic', label: '满足条件自动开工' }]
const reviewOptions = [{ value: 'manual', label: '人工审核' }, { value: 'executor', label: '执行人确认完成' }]
const notificationOptions = [{ value: 'standard', label: '站内提醒' }, { value: 'off', label: '关闭提醒' }]

export default {
  props: {
    modelValue: { type: Object, required: true },
    personal: Boolean,
    projectLevel: Boolean,
    disabled: Boolean
  },
  emits: ['update:modelValue'],
  computed: {
    fields() {
      const fields = [
        { key: 'startMode', label: '开工方式', values: startOptions },
        { key: 'reviewMode', label: '审核方式', values: this.personal ? reviewOptions.slice(1) : reviewOptions }
      ]
      if (this.projectLevel) fields.push({ key: 'notificationMode', label: '站内提醒', values: notificationOptions })
      return fields
    }
  },
  methods: {
    change(field, event) {
      const option = field.values[Number(event.detail.value)]
      if (option) this.$emit('update:modelValue', { ...this.modelValue, [field.key]: option.value })
    }
  }
}
</script>
<style scoped>
.workflow-options{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:8px;margin:8px 0 12px}
.option-label{display:block;margin-bottom:4px;font-size:12px;font-weight:600;color:var(--muted, #40544e)}
.option-control{display:block;padding:7px 9px;border:1px solid var(--accent-border, #c9ddd0);border-radius:8px;background:var(--raised, #f7fbf8);font-size:13px;color:var(--ink, #172622);overflow-wrap:anywhere}
</style>
