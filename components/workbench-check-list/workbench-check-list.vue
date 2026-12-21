<template>
  <div class="workbench-check-list" role="group" :aria-label="label">
    <component :is="'button'" v-for="option in options" :key="option[valueKey]" type="button" role="checkbox"
      class="check-option wb-control" :aria-checked="modelValue.includes(option[valueKey])" :disabled="disabled"
      @click="toggle(option[valueKey])">
      <span class="check-box" aria-hidden="true"></span>{{ option[labelKey] }}
    </component>
  </div>
</template>

<script>
export default {
  props: {
    options: { type: Array, required: true }, modelValue: { type: Array, required: true },
    label: String, valueKey: { type: String, default: 'id' }, labelKey: { type: String, default: 'label' }, disabled: Boolean
  },
  emits: ['update:modelValue'],
  methods: {
    toggle(value) {
      const selected = this.modelValue
      this.$emit('update:modelValue', selected.includes(value) ? selected.filter(id => id !== value) : [...selected, value])
    }
  }
}
</script>

<style scoped>
.workbench-check-list { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr)); gap: 6px; }
.check-option { justify-content: flex-start; text-align: left; overflow-wrap: anywhere; }
.check-option[aria-checked="true"]:not(:disabled) { border-color: var(--accent-border); background: var(--soft); }
.check-box { flex: 0 0 14px; width: 14px; height: 14px; border: 1px solid var(--accent-line); border-radius: 3px; }
.check-option[aria-checked="true"] .check-box { display: grid; place-items: center; border-color: var(--accent); background: var(--accent); }
.check-option[aria-checked="true"] .check-box::after {
  content: ''; width: 4px; height: 7px; border: solid var(--on-accent); border-width: 0 1.5px 1.5px 0; transform: translateY(-1px) rotate(45deg);
}
</style>
