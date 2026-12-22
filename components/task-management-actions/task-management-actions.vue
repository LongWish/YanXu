<template>
  <div v-if="task" class="task-management-actions">
    <component :is="'button'" v-for="action in actions" :key="action.id" type="button" class="wb-control"
      :class="{ 'is-danger': action.id === 'delete' }" :disabled="busy" @click="$emit('action', action.id, task)">
      {{ action.label }}
    </component>
  </div>
</template>

<script>
const reviewStates = ['pending_review', 'recheck', 'approved']
const unpublishedStates = ['waiting', 'scheduled', 'ready']

export default {
  props: { task: Object, busy: Boolean },
  emits: ['action'],
  computed: {
    actions() {
      const { status } = this.task
      const actions = []
      if (status !== 'approved') actions.push({ id: 'edit', label: status === 'draft' ? '编辑草稿' : '编辑任务' })
      if (status === 'draft') actions.push({ id: 'publish', label: '发布任务' })
      if (reviewStates.includes(status)) actions.push({ id: 'update_review_basis', label: '调整验收依据' })
      if (status === 'approved') actions.push({ id: 'revoke_acceptance', label: '撤回验收' })
      if (unpublishedStates.includes(status)) actions.push({ id: 'withdraw_publication', label: '撤回派发' })
      actions.push({ id: 'delete', label: '删除任务' })
      return actions
    }
  }
}
</script>

<style scoped>
.task-management-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
</style>
