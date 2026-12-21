<template>
  <div class="project-form">
    <template v-if="!creating">
      <p v-if="readonly" class="form-note">你可以查看项目设置。组长可以修改。</p>
      <nav class="settings-tabs" aria-label="项目设置分类">
        <component :is="'button'" v-for="tab in tabs" :key="tab.id" type="button" class="wb-control is-quiet"
          :aria-pressed="section === tab.id" :disabled="busy" @click="$emit('change', { section: tab.id, savedNotice: '' })">{{ tab.label }}</component>
      </nav>
    </template>
    <div v-if="creating" class="mode-summary">
      <div><strong>{{ modeTitle }}</strong><p>{{ workflowSummary(value.workflow).join(' · ') }}</p></div>
      <component :is="'button'" type="button" class="wb-control is-quiet" :disabled="busy" @click="$emit('back')">更换模式</component>
    </div>

    <div v-if="creating || section === 'info'" class="project-fields">
      <div>
        <label for="project-form-name">项目名称</label>
        <p v-if="readonly" class="read-value">{{ value.name }}</p>
        <component :is="'input'" v-else id="project-form-name" class="wb-input" :value="value.name" aria-label="项目名称" maxlength="100"
          :disabled="busy" @input="field('name', $event.target.value)" />
      </div>
      <div>
        <label for="project-form-goal">项目目标</label>
        <p v-if="readonly" class="read-value">{{ value.goal }}</p>
        <component :is="'textarea'" v-else id="project-form-goal" class="project-goal-input" :value="value.goal" aria-label="项目目标"
          maxlength="4000" :disabled="busy" @input="field('goal', $event.target.value)" />
      </div>
      <div>
        <label for="project-form-due">项目截止时间（选填，北京时间）</label>
        <p v-if="readonly" class="read-value">{{ value.dueAt || '未设置' }}</p>
        <workbench-date v-else input-id="project-form-due" label="项目截止时间" placeholder="选择项目截止时间"
          :model-value="value.dueAt" with-time :disabled="busy" @update:model-value="field('dueAt', $event)" />
      </div>
    </div>

    <div v-if="(creating && value.mode === 'custom') || (!creating && section === 'workflow')" class="project-workflow">
      <template v-if="!creating">
        <p class="form-note">当前模式 · <strong>{{ currentMode.title }}</strong></p>
        <p class="form-note">开工和审核方式用于预填新任务。站内提醒对整个项目生效。</p>
        <div v-if="!readonly && !personal" class="preset-reset">
          <span>套用预设</span>
          <component :is="'button'" v-for="mode in teamPresets" :key="mode.id" type="button" class="wb-control"
            :disabled="busy" @click="field('workflow', workflowSettings({ preset: mode.id }))">{{ mode.title }}</component>
        </div>
      </template>
      <workflow-options v-if="!readonly" :model-value="value.workflow" project-level :personal="personal" :disabled="busy"
        @update:model-value="field('workflow', $event)" />
      <div v-else class="readonly-workflow">
        <div v-for="(setting, index) in workflowSummary(value.workflow)" :key="index">
          <span>{{ workflowLabels[index] }}</span><strong>{{ setting }}</strong>
        </div>
      </div>
    </div>

    <template v-if="!creating && section === 'policy'">
      <recheck-policy-options v-if="!readonly" :model-value="value.policy" :disabled="busy" @update:model-value="field('policy', $event)" />
      <div v-else class="readonly-workflow">
        <div><span>成果复核规则</span><strong>{{ recheckPolicyLabel(value.policy) }}</strong></div>
      </div>
    </template>

    <p v-if="value.savedNotice" class="form-note" role="status">{{ value.savedNotice }}</p>
    <footer class="form-actions">
      <component :is="'button'" type="button" v-if="!creating && !readonly && section === 'info'" class="wb-control is-danger delete-project" :disabled="busy" @click="$emit('delete')">删除项目</component>
      <component :is="'button'" type="button" v-if="creating" class="wb-control is-quiet" :disabled="busy" @click="$emit('close')">取消</component>
      <component :is="'button'" type="button" v-if="!readonly" class="primary" :disabled="busy" @click="$emit('save', section)">
        {{ creating ? '创建项目' : tabSaveLabels[section] }}
      </component>
    </footer>
  </div>
</template>

<script>
import WorkflowOptions from '@/components/workflow-options/workflow-options.vue'
import WorkbenchDate from '@/components/workbench-date/workbench-date.vue'
import RecheckPolicyOptions, { recheckPolicyLabel } from '@/components/recheck-policy-options/recheck-policy-options.vue'
import { workflowPresets, customProjectMode, workflowMode, workflowSettings, workflowSummary } from '@/services/project.js'

const tabs = [{ id: 'info', label: '项目信息' }, { id: 'workflow', label: '新任务默认' }, { id: 'policy', label: '成果复核' }]
const tabSaveLabels = { info: '保存项目信息', workflow: '保存默认设置', policy: '保存复核规则' }
const workflowLabels = ['开工方式', '审核方式', '站内提醒']
const teamPresets = workflowPresets.filter(mode => mode.id !== 'personal')

export default {
  components: { WorkflowOptions, WorkbenchDate, RecheckPolicyOptions },
  props: { value: { type: Object, required: true }, readonly: Boolean, busy: Boolean },
  emits: ['change', 'back', 'save', 'close', 'delete'],
  data() { return { tabs, tabSaveLabels, workflowLabels, teamPresets } },
  computed: {
    creating() { return !this.value.id },
    section() { return this.value.section || 'info' },
    personal() { return this.value.workflow.preset === 'personal' },
    currentMode() { return workflowMode(this.value.workflow) },
    modeTitle() { return this.value.mode === 'custom' ? customProjectMode.title : this.currentMode.title }
  },
  methods: {
    recheckPolicyLabel, workflowSettings, workflowSummary,
    field(key, value) { this.$emit('change', { [key]: value, savedNotice: '' }) }
  }
}
</script>

<style scoped>
.project-form { display: grid; gap: 14px; margin-top: 12px; }
.settings-tabs, .preset-reset, .form-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.settings-tabs { border-bottom: 1px solid var(--line); padding-bottom: 8px; }
.project-fields { display: grid; gap: 13px; }
.project-fields label { display: block; margin-bottom: 5px; color: var(--muted); font-size: 13px; font-weight: 650; }
.project-goal-input { width: 100%; min-height: 104px; padding: 8px 10px; resize: vertical; border: 1px solid var(--line); border-radius: 7px; background: var(--raised); color: var(--ink); font: inherit; }
.project-goal-input:focus { outline: none; border-color: var(--accent-line); box-shadow: 0 0 0 2px var(--tint); }
.read-value { white-space: pre-wrap; overflow-wrap: anywhere; }
.mode-summary, .readonly-workflow { border: 1px solid var(--line); border-radius: 9px; background: var(--raised); padding: 9px 11px; }
.mode-summary { display: flex; justify-content: space-between; align-items: center; gap: 6px; flex-wrap: wrap; }
.mode-summary p, .form-note { color: var(--muted); font-size: 12px; line-height: 1.5; }
.project-workflow { border-top: 1px solid var(--line); padding-top: 11px; }
.preset-reset { margin-top: 9px; color: var(--muted); font-size: 12px; }
.readonly-workflow { display: grid; gap: 12px; margin-top: 8px; }
.readonly-workflow div { display: grid; gap: 3px; }
.readonly-workflow span { color: var(--muted); font-size: 12px; }
.form-actions { justify-content: flex-end; }
.form-actions .primary { min-height: 34px; padding-inline: 13px; }
.form-actions .delete-project { margin-right: auto; }
</style>
