<template>
  <view class="network">
    <view v-if="tasks.length" class="network-viewport">
      <scroll-view scroll-x class="network-scroll">
        <view class="network-board" :style="{ width: diagram.width + 'px', height: diagram.height + 'px' }">
          <template v-for="edge in diagram.edges" :key="edge.id">
            <view v-for="(segment, index) in edge.segments" :key="index"
              class="network-edge" :class="{pending: edge.pending, arrow: index === edge.segments.length - 1}" :style="segment" />
          </template>
          <button v-for="node in diagram.nodes" :key="node.task.taskId" class="network-node"
            :class="{active: node.task.taskId === selectedId, approved: node.task.status === 'approved', late: node.task.overdue}"
            :style="{ left: node.left + 'px', top: node.top + 'px' }"
            :aria-pressed="editable ? node.task.taskId === selectedId : undefined"
            @click="$emit('select-task', node.task.taskId)">
            <text class="node-title">{{ node.task.title }}</text>
            <view class="node-owner">
              <member-avatar :src="avatars[node.task.assigneeUid]" :name="names[node.task.assigneeUid]" :size="18" />
              <text class="node-meta">{{ names[node.task.assigneeUid] || '项目成员' }} · {{ formatTime(node.task.dueAt) }}</text>
            </view>
            <text class="node-status">{{ statusLabels[node.task.status] || '状态待更新' }}{{ node.task.overdue ? ' · 逾期' : '' }}</text>
          </button>
        </view>
      </scroll-view>
    </view>
    <text v-else class="network-note">项目还没有任务</text>
    <text v-if="diagram.unresolved.length" class="network-note">存在循环依赖，相关任务已列在图的末尾。</text>
  </view>
</template>

<script>
import { formatTime, statusLabels } from '@/services/project.js'
import { taskLayers } from '@/services/task-network.mjs'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'

const nodeWidth = 200
const nodeHeight = 96
const horizontalGap = 22
const verticalGap = 48
const inset = 16

function segment(left, top, width, height) {
  return { left: left + 'px', top: top + 'px', width: width + 'px', height: height + 'px' }
}

export default {
  components: { MemberAvatar },
  props: {
    tasks: { type: Array, required: true },
    names: { type: Object, required: true },
    avatars: { type: Object, default: () => ({}) },
    selectedId: { type: String, default: '' },
    editable: { type: Boolean, default: false }
  },
  emits: ['select-task'],
  data() { return { statusLabels } },
  methods: { formatTime },
  computed: {
    diagram() {
      const { layers, unresolved } = taskLayers(this.tasks)
      const rows = unresolved.length ? [...layers, unresolved] : layers
      const byId = new Map(this.tasks.map(task => [task.taskId, task]))
      const rowWidth = count => count * (nodeWidth + horizontalGap) - horizontalGap
      const width = Math.max(nodeWidth, ...rows.map(row => rowWidth(row.length))) + 2 * inset
      const height = Math.max(nodeHeight, rows.length * (nodeHeight + verticalGap) - verticalGap) + 2 * inset
      const nodes = rows.flatMap((row, rowIndex) => row.map((id, index) => ({
        task: byId.get(id), rowIndex,
        left: (width - rowWidth(row.length)) / 2 + index * (nodeWidth + horizontalGap),
        top: inset + rowIndex * (nodeHeight + verticalGap)
      })))
      const positions = new Map(nodes.map(node => [node.task.taskId, node]))
      const edges = nodes.flatMap(to => [...new Set(to.task.prerequisiteIds || [])].flatMap(id => {
        const from = positions.get(id)
        if (!from || from.rowIndex >= to.rowIndex) return []
        const x = from.left + nodeWidth / 2
        const y = from.top + nodeHeight
        const endX = to.left + nodeWidth / 2
        const middle = to.top - verticalGap / 2
        const bypass = to.rowIndex - from.rowIndex > 1 ? from.left + nodeWidth + horizontalGap / 2 : x
        return [{
          id: JSON.stringify([id, to.task.taskId]),
          pending: from.task.status !== 'approved',
          segments: [
            segment(x, y, 2, verticalGap / 2),
            segment(Math.min(x, bypass), y + verticalGap / 2, Math.abs(bypass - x) + 2, 2),
            segment(bypass, y + verticalGap / 2, 2, middle - y - verticalGap / 2 + 2),
            segment(Math.min(bypass, endX), middle, Math.abs(endX - bypass) + 2, 2),
            segment(endX, middle, 2, verticalGap / 2 - 1)
          ]
        }]
      }))
      return { nodes, edges, width, height, unresolved }
    }
  }
}
</script>

<style scoped lang="scss">
@import '@/styles/yanxu.scss';

.network-viewport {
  margin: 12px 0;
  overflow: hidden;
  border: 1px solid $edge;
  border-radius: $radius-lg;
  background: $surface;
  box-shadow: $shadow-xs, $edge-highlight;
}
.network-scroll { width: 100%; }
.network-board {
  position: relative;
  min-width: 232px;
  margin: 0 auto;
  background-image: linear-gradient($edge 1px, transparent 1px), linear-gradient(90deg, $edge 1px, transparent 1px);
  background-size: 26px 26px;
}
.network-edge { position: absolute; background: #8ec7a6; pointer-events: none; }
.network-edge.pending { background: #c8d9cd; }
.network-edge.arrow::after {
  position: absolute;
  bottom: 1px;
  left: -3px;
  width: 6px;
  height: 6px;
  border: solid #8ec7a6;
  border-width: 0 2px 2px 0;
  transform: rotate(45deg);
  content: '';
}
.network-edge.pending.arrow::after { border-color: #b6cdbb; }
.network-node {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 3px;
  box-sizing: border-box;
  width: 200px;
  height: 96px;
  margin: 0;
  padding: 11px 13px;
  border: 1px solid $edge;
  border-radius: $radius-md;
  color: $ink;
  background: $paper;
  box-shadow: $shadow-sm, $edge-highlight;
  line-height: 1.4;
  text-align: left;
}
.network-node::after { border: 0; }
.network-node.approved { background: #edf7f1; }
.network-node.late { background: $risk-bg; border-color: #f2d2cb; }
.network-node.active, .network-node:focus-visible { outline: 2px solid $accent-bright; outline-offset: 1px; }
.node-title, .node-meta { display: block; width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.node-title { font-size: 15px; font-weight: 700; }
.node-meta, .network-note { color: $muted; font-size: 12px; }
.node-owner { display: flex; align-items: center; gap: 5px; width: 100%; min-width: 0; }
.node-owner .node-meta { flex: 1; width: auto; min-width: 0; }
.node-status { padding: 1px 8px; border-radius: 999px; color: $accent-dark; background: $accent-wash; font-size: 12px; }
.late .node-status { color: $risk; background: #f4d8d2; }
</style>
