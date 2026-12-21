<template>
  <section class="recheck-policy" aria-labelledby="project-recheck-title">
    <h3 id="project-recheck-title">成果复核规则</h3>
    <p id="project-recheck-help">撤回验收或调整已提交成果的验收依据时，按这里的规则处理。例如上游测量数据的验收被撤回，已经通过的结果图要不要重查。</p>
    <radio-group class="policy-options" aria-labelledby="project-recheck-title" aria-describedby="project-recheck-help"
      @change="select($event.detail.value)">
      <label v-for="option in options" :key="option.id" class="policy-option" :class="{ selected: option.id === modelValue, 'is-disabled': disabled }" @click="select(option.id)">
        <!-- #ifdef H5 -->
        <component :is="'input'" class="policy-radio" type="radio" name="project-recheck-policy" :value="option.id" :checked="option.id === modelValue"
          :disabled="disabled" :aria-labelledby="'policy-title-' + option.id" :aria-describedby="'policy-help-' + option.id"
          @click.stop @change.stop="select(option.id)" />
        <!-- #endif -->
        <!-- #ifndef H5 -->
        <radio :value="option.id" :checked="option.id === modelValue" :disabled="disabled" />
        <!-- #endif -->
        <span class="policy-copy">
          <strong :id="'policy-title-' + option.id">{{ option.title }}</strong>
          <span :id="'policy-help-' + option.id">{{ option.effect }} {{ option.permission }}</span>
        </span>
      </label>
    </radio-group>
    <p>待审成果的验收依据失效时，也会进入待复核。直接撤回验收会让该任务回到待修改。设置仅影响后续变更。</p>
  </section>
</template>

<script>
const options = [
  {
    id: 'preserve',
    title: '保留已通过结果',
    effect: '受影响的已通过成果继续有效，后续任务仍可使用。',
    permission: '组长或管理员可确认变更。'
  },
  {
    id: 'automatic',
    title: '重新核对受影响的成果',
    effect: '受影响的已通过成果进入待复核，保留原提交版本。',
    permission: '组长或管理员可确认变更。'
  },
  {
    id: 'owner_confirmation',
    title: '由组长确认后重新核对',
    effect: '变更经组长确认后，受影响的已通过成果进入待复核。',
    permission: '管理员可预览影响，仅组长可确认变更。'
  }
]

export function recheckPolicyLabel(id) { return (options.find(option => option.id === id) ?? options[0]).title }

export default {
  props: { modelValue: { type: String, required: true }, disabled: Boolean },
  emits: ['update:modelValue'],
  data() { return { options } },
  methods: {
    select(value) {
      if (!this.disabled && value !== this.modelValue) this.$emit('update:modelValue', value)
    }
  }
}
</script>

<style scoped>
.recheck-policy { margin-top: 14px; }
.recheck-policy p { margin: 4px 0 8px; color: var(--muted); font-size: 12px; line-height: 1.55; }
.policy-options { display: grid; gap: 6px; }
.policy-option {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 9px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--raised);
  cursor: pointer;
}
.policy-option.is-disabled { cursor: not-allowed; }
.policy-option.selected { background: var(--soft); border-color: var(--accent-line); }
.policy-radio { flex: none; margin: 3px 0 0; accent-color: var(--accent); }
.policy-copy { min-width: 0; display: grid; gap: 1px; color: var(--muted); font-size: 12px; line-height: 1.45; }
.policy-copy strong { color: var(--ink); font-size: 13px; }
</style>
