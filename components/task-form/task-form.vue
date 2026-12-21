<template>
  <div class="task-form">
    <div class="create-fields">
      <section v-if="value.plan" class="create-section">
        <h3>任务安排</h3>
        <div>
          <component :is="'label'" class="field-label" for="new-task-title">任务标题</component>
          <component :is="'input'" id="new-task-title" class="wb-input" type="text" maxlength="200"
            placeholder="例如：整理实验测量数据" :value="value.name" :readonly="!draft" :disabled="busy"
            @input="change('name', $event.target.value)" />
        </div>
        <div>
          <span class="field-label">执行人</span>
          <workbench-select :options="members" label-key="nickname" label="执行人"
            :model-value="members.findIndex(item => item.uid === value.assigneeUid)" :disabled="busy"
            @update:model-value="$emit('assignee', $event)" />
        </div>
        <div>
          <component :is="'label'" class="field-label" for="task-due-time">截止时间 <small v-if="draft">发布必填</small></component>
          <workbench-date input-id="task-due-time" label="截止时间" placeholder="选择截止时间" with-time
            :model-value="value.dueAt" :clearable="draft" :disabled="busy" @update:model-value="change('dueAt', $event)" />
          <p v-if="value.needsPublishDeadline && !value.dueAt" class="field-error" role="alert">发布前请填写截止时间。</p>
        </div>
        <div>
          <component :is="'label'" class="field-label" for="task-planned-start">计划开始 <small>选填</small></component>
          <workbench-date input-id="task-planned-start" label="计划开始" placeholder="选择最早开工时间" with-time default-time="09:00"
            :model-value="value.plannedStartAt" :disabled="busy" @update:model-value="change('plannedStartAt', $event)" />
          <p class="field-note">只有到了该时间且前置通过，任务才可开工。</p>
        </div>
      </section>
      <section v-else class="create-section">
        <h3>{{ value.name }}</h3>
        <div v-if="value.canExtend">
          <component :is="'label'" class="field-label" for="task-extended-due-time">延期截止时间</component>
          <workbench-date input-id="task-extended-due-time" label="延期截止时间" placeholder="选择延期截止时间"
            :model-value="value.dueAt" with-time :clearable="false" :disabled="busy" @update:model-value="change('dueAt', $event)" />
        </div>
      </section>

      <section v-if="value.plan || value.canExtend" class="create-section">
        <h3>交付与验收</h3>
        <div v-if="value.plan">
          <component :is="'label'" class="field-label" for="new-task-deliverable">交付物</component>
          <component :is="'textarea'" id="new-task-deliverable" class="wb-textarea" maxlength="4000"
            placeholder="例如：测量数据表" :value="value.deliverable" :disabled="busy"
            @input="change('deliverable', $event.target.value)" />
        </div>
        <div v-if="value.plan">
          <component :is="'label'" class="field-label" for="new-task-acceptance">验收要求</component>
          <component :is="'textarea'" id="new-task-acceptance" class="wb-textarea" maxlength="4000"
            placeholder="例如：每列都标注测量单位" :value="value.acceptanceCriteria" :disabled="busy"
            @input="change('acceptanceCriteria', $event.target.value)" />
        </div>
        <component :is="'button'" type="button" class="material-toggle" role="switch" :aria-checked="value.requireDeliveryMaterials"
          :disabled="busy" @click="change('requireDeliveryMaterials', !value.requireDeliveryMaterials)">
          <i aria-hidden="true"></i>必须附交付材料（文件或链接）
        </component>
      </section>

      <section class="create-section create-workflow">
        <h3>开工与审核</h3>
        <workflow-options :model-value="value.modes" :personal="personal" :disabled="busy"
          @update:model-value="change('modes', $event)" />
        <template v-if="value.status !== 'approved' && value.modes.reviewMode === 'manual'">
          <p class="field-note">可指定多位审核人。留空由符合条件的组长或管理员审核。</p>
          <div v-if="reviewers.length" class="reviewer-choices" role="group" aria-label="指定审核人">
            <component :is="'button'" v-for="member in reviewers" :key="member.uid" type="button" class="wb-control reviewer-choice"
              :aria-pressed="value.reviewerUids.includes(member.uid)" :disabled="busy" @click="toggleReviewer(member.uid)">
              {{ member.nickname }}
            </component>
          </div>
        </template>
      </section>
    </div>
    <footer class="create-actions">
      <p v-if="error" class="create-error" role="alert">{{ error }}</p>
      <p v-if="!value.id">有前置任务时，先保存草稿，到画布连线后再发布。</p>
      <p v-else-if="value.plan">可在工作网络查看和调整前置关系。</p>
      <div>
        <component :is="'button'" v-if="!value.id" type="button" class="wb-control" :disabled="busy" @click="$emit('save', false)">直接发布</component>
        <component :is="'button'" v-if="canHandoff" type="button" class="wb-control" :disabled="busy" @click="$emit('handoff')">交接执行人</component>
        <component :is="'button'" type="button" class="primary" :disabled="busy" @click="$emit('save', draft)">{{ draft ? '保存草稿' : '保存任务' }}</component>
      </div>
    </footer>
  </div>
</template>

<script>
import WorkbenchDate from '@/components/workbench-date/workbench-date.vue'
import WorkbenchSelect from '@/components/workbench-select/workbench-select.vue'
import WorkflowOptions from '@/components/workflow-options/workflow-options.vue'

export default {
  components: { WorkbenchDate, WorkbenchSelect, WorkflowOptions },
  props: {
    value: { type: Object, required: true }, members: { type: Array, required: true },
    reviewers: { type: Array, required: true }, personal: Boolean, canHandoff: Boolean, busy: Boolean, error: String
  },
  emits: ['change', 'assignee', 'save', 'handoff'],
  computed: {
    draft() { return !this.value.id || this.value.status === 'draft' }
  },
  methods: {
    change(key, value) { this.$emit('change', { [key]: value }) },
    toggleReviewer(uid) {
      const reviewers = this.value.reviewerUids
      this.change('reviewerUids', reviewers.includes(uid) ? reviewers.filter(id => id !== uid) : [...reviewers, uid])
    }
  }
}
</script>

<style scoped>
.task-form { margin-top: 16px; }
.create-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.create-section {
  display: grid; gap: 11px; align-content: start; min-width: 0; padding: 14px 16px;
  border: 1px solid var(--line); border-radius: 11px; background: var(--paper);
}
.create-section h3 { color: var(--ink); font-size: 15px; line-height: 1.4; }
.field-label { display: block; margin-bottom: 5px; color: var(--ink); font-size: 13px; font-weight: 640; }
.field-label small { margin-left: 4px; color: var(--muted); font-size: 11px; font-weight: 500; }
.create-section .field-note, .create-actions p { color: var(--muted); font-size: 12px; line-height: 1.45; }
.create-section .field-label + .workbench-date + .field-note { margin-top: 5px; }
.field-error { margin-top: 5px; color: var(--danger); font-size: 12px; }
.create-workflow { grid-column: 1 / -1; gap: 6px; }
.reviewer-choices { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 3px; }
.reviewer-choice[aria-pressed="true"] { border-color: var(--accent); }
.material-toggle {
  display: inline-flex; align-items: center; justify-self: start; gap: 8px; padding: 3px 0; border: 0;
  background: none; color: var(--ink); font: inherit; font-size: 12px; cursor: pointer; text-align: left;
}
.material-toggle i {
  position: relative; flex: 0 0 30px; height: 17px; border: 1px solid var(--line); border-radius: 10px;
  background: var(--raised);
}
.material-toggle i::after {
  content: ''; position: absolute; top: 2px; left: 2px; width: 11px; height: 11px;
  border-radius: 50%; background: var(--muted);
}
.material-toggle[aria-checked="true"] i { border-color: var(--accent); background: var(--accent); }
.material-toggle[aria-checked="true"] i::after { left: 15px; background: var(--on-accent); }
.create-actions {
  position: sticky; bottom: 0; z-index: 1; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 10px; margin-top: 13px; padding: 12px; border: 1px solid var(--line); border-radius: 10px; background: var(--paper);
}
.create-actions > div { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
.create-actions .create-error {
  flex: 0 0 100%; padding: 6px 9px; border: 1px solid var(--danger-line);
  border-radius: 6px; background: var(--danger-bg); color: var(--danger); overflow-wrap: anywhere;
}
.create-actions .primary { min-height: 34px; padding-inline: 12px; }
@media (max-width: 680px) {
  .create-fields { grid-template-columns: minmax(0, 1fr); }
}
</style>
