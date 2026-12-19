<template>
  <view class="graph">
    <view class="graph-heading">
      <view><text class="graph-title">任务网络</text><text class="graph-tip">单击查看详情，双击打开任务。拖动端口连线，选中连线可断开。</text></view>
      <view class="tools">
        <button class="graph-button" :disabled="!tasks.length" @click="fit">适应画布</button>
        <button class="graph-button strong" :disabled="!tasks.length" @click="organize">一键整理</button>
      </view>
    </view>
    <view ref="viewport" class="viewport">
      <view class="scaled" :style="{ width: Math.ceil(diagram.width * zoom) + 'px', height: Math.ceil(diagram.height * zoom) + 'px' }">
        <view ref="board" class="board" :style="{ width: diagram.width + 'px', height: diagram.height + 'px', transform: 'scale(' + zoom + ')' }">
          <button v-for="edge in diagram.edges" :key="edge.id" class="edge" :class="{pending: edge.pending, chosen: chosenEdge === edge.id}"
            :style="edge.style" :aria-label="edge.label" @click="choose(edge)">
            <view class="stroke" />
          </button>
          <view v-if="previewStyle" class="edge ghost" :style="previewStyle"><view class="stroke" /></view>
          <view v-if="alignment.x !== null" class="alignment-guide vertical" :style="{ left: (alignment.x + nodeWidth / 2) + 'px' }" aria-hidden="true" />
          <view v-if="alignment.y !== null" class="alignment-guide horizontal" :style="{ top: (alignment.y + nodeHeight / 2) + 'px' }" aria-hidden="true" />
          <view v-for="node in diagram.nodes" :key="node.task.taskId" class="node" :class="{active: selectedId === node.task.taskId || portSource === node.task.taskId, dragging: draggingId === node.task.taskId}"
            :style="{ left: node.x + 'px', top: node.y + 'px' }" :data-node="node.task.taskId">
            <button v-if="editable && canReceive(node.task)" class="port inbound" :data-target="node.task.taskId" aria-label="接收前置任务" @click.stop="finishPort(node.task.taskId)" />
            <button class="node-body" @click="select(node.task.taskId)" @dblclick="$emit('open', node.task.taskId)">
              <text class="node-title">{{ node.task.title }}</text>
              <text class="node-meta">{{ names[node.task.assigneeUid] || '待分配' }}</text>
              <text class="state" :data-state="node.task.status">{{ statusLabels[node.task.status] || node.task.status }}</text>
            </button>
            <button v-if="editable" class="port outbound" :aria-label="'从 ' + node.task.title + ' 添加依赖'" @click.stop="selectPort(node.task.taskId)" />
          </view>
          <text v-if="!tasks.length" class="empty">新建任务后，节点会出现在画布上。</text>
        </view>
      </view>
    </view>
    <view class="graph-footer">
      <text>前置 → 后续</text>
      <text v-if="portSource">请选择后续任务的左侧端口</text>
      <template v-if="selectedEdge">
        <text>{{ selectedEdge.label }}</text>
        <button v-if="editable && canReceive(selectedEdge.target)" class="graph-button" @click="remove">断开连线</button>
      </template>
    </view>
  </view>
</template>

<script>
import { orderTaskLayers, taskLayers } from '@/services/task-network.mjs'
import { statusLabels } from '@/services/project.js'

const nodeWidth = 148
const nodeHeight = 86
const columnGap = 78
const rowGap = 35
const inset = 28
const snapDistance = 10
const nodeSpacing = 18
const minimumPosition = 18
const layoutStoragePrefix = 'yanxu:task-layout:v1:'

function closestAlignment(nodes, axis, position, tolerance) {
  let match = null
  for (const node of nodes) {
    const distance = Math.abs(node[axis] - position)
    if (distance > tolerance) continue
    match = node[axis]
    tolerance = distance
  }
  return match
}

function overlaps(a, b) {
  const width = nodeWidth + nodeSpacing
  const height = nodeHeight + nodeSpacing
  return a.x < b.x + width && b.x < a.x + width &&
    a.y < b.y + height && b.y < a.y + height
}

function positionBeside(node, occupied) {
  // Keep the original row or column whenever a neighboring slot is free.
  const candidates = occupied.flatMap(other => [
    { x: other.x - (nodeWidth + nodeSpacing), y: node.y },
    { x: other.x + (nodeWidth + nodeSpacing), y: node.y },
    { x: node.x, y: other.y - (nodeHeight + nodeSpacing) },
    { x: node.x, y: other.y + (nodeHeight + nodeSpacing) }
  ])
  let nearest
  let distance = Infinity
  for (const candidate of candidates) {
    const offset = Math.hypot(candidate.x - node.x, candidate.y - node.y)
    if (offset >= distance || candidate.x < minimumPosition || candidate.y < minimumPosition ||
      occupied.some(other => overlaps(candidate, other))) continue
    nearest = candidate
    distance = offset
  }
  return nearest
}

function arrangeAround(id, position, neighbors) {
  const occupied = [position]
  const positions = { [id]: position }
  const displaced = []
  for (const node of neighbors) {
    if (overlaps(node, position)) {
      displaced.push(node)
    } else {
      positions[node.task.taskId] = { x: node.x, y: node.y }
      occupied.push(node)
    }
  }
  for (const node of displaced) {
    const slot = positionBeside(node, occupied)
    occupied.push(slot)
    positions[node.task.taskId] = slot
  }
  return positions
}

function line(x, y, endX, endY) {
  return {
    left: x + 'px', top: y + 'px',
    width: Math.hypot(endX - x, endY - y) + 'px',
    transform: 'rotate(' + Math.atan2(endY - y, endX - x) + 'rad)'
  }
}

export default {
  props: {
    tasks: { type: Array, required: true },
    names: { type: Object, required: true },
    layoutKey: { type: String, default: '' },
    selectedId: { type: String, default: '' },
    editable: { type: Boolean, default: false }
  },
  emits: ['select', 'open', 'connect', 'disconnect'],
  data() {
    return {
      statusLabels, nodeWidth, nodeHeight, positions: {}, alignment: { x: null, y: null },
      zoom: 1, chosenEdge: '', portSource: '', pointer: null, stopDrag: null, suppressClick: false,
      draggingId: '', layoutTarget: null, layoutFrame: 0
    }
  },
  computed: {
    columns() {
      const { layers, unresolved } = taskLayers(this.tasks)
      const ordered = orderTaskLayers(this.tasks, layers)
      return unresolved.length ? [...ordered, unresolved] : ordered
    },
    diagram() {
      const columns = this.columns
      const byId = new Map(this.tasks.map(task => [task.taskId, task]))
      const maxRows = Math.max(1, ...columns.map(column => column.length))
      const stride = nodeHeight + rowGap
      const occupied = this.tasks.map(task => this.positions[task.taskId]).filter(Boolean)
      const nodes = columns.flatMap((column, index) => column.map((id, row) => {
        let position = this.positions[id]
        if (!position) {
          position = { x: inset + index * (nodeWidth + columnGap), y: inset + ((maxRows - column.length) / 2 + row) * stride }
          if (occupied.some(other => overlaps(position, other))) position = positionBeside(position, occupied)
          occupied.push(position)
        }
        return { task: byId.get(id), ...position }
      }))
      const lookup = new Map(nodes.map(node => [node.task.taskId, node]))
      const edges = nodes.flatMap(to => (to.task.prerequisiteIds || []).flatMap(fromId => {
        const from = lookup.get(fromId)
        if (!from) return []
        return [{
          id: JSON.stringify([fromId, to.task.taskId]), fromId, target: to.task,
          label: from.task.title + ' → ' + to.task.title, pending: from.task.status !== 'approved',
          style: line(from.x + nodeWidth, from.y + nodeHeight / 2, to.x, to.y + nodeHeight / 2)
        }]
      }))
      return {
        nodes, edges,
        width: Math.max(360, ...nodes.map(node => node.x + nodeWidth + inset)),
        height: Math.max(420, ...nodes.map(node => node.y + nodeHeight + inset))
      }
    },
    selectedEdge() { return this.diagram.edges.find(edge => edge.id === this.chosenEdge) },
    previewStyle() { return this.pointer && line(...this.pointer) }
  },
  mounted() {
    // #ifdef H5
    this.restoreLayout()
    // Read the native event so uni-app's event wrapper doesn't hide the pointer fields.
    const board = this.$refs.board?.$el || this.$refs.board
    board?.addEventListener('pointerdown', this.beginDrag)
    // #endif
  },
  beforeUnmount() {
    // #ifdef H5
    const board = this.$refs.board?.$el || this.$refs.board
    board?.removeEventListener('pointerdown', this.beginDrag)
    this.stopDrag?.()
    cancelAnimationFrame(this.layoutFrame)
    // #endif
  },
  methods: {
    canReceive(task) {
      return ['draft', 'ready', 'waiting', 'scheduled', 'pending_review', 'recheck', 'approved'].includes(task.status)
    },
    select(id) {
      if (this.suppressClick) return
      this.chosenEdge = ''
      this.$emit('select', id)
    },
    choose(edge) { this.chosenEdge = edge.id; this.portSource = ''; this.$emit('select', edge.target.taskId) },
    remove() {
      const edge = this.selectedEdge
      if (!edge) return
      this.$emit('disconnect', edge.fromId, edge.target.taskId)
      this.chosenEdge = ''
    },
    fit() {
      const width = this.$refs.viewport?.$el?.clientWidth || this.$refs.viewport?.clientWidth || 520
      this.zoom = this.zoom < 1 ? 1 : Math.max(.35, Math.min(1, (width - 10) / this.diagram.width))
    },
    organize() {
      // #ifdef H5
      this.stopDrag?.()
      this.finishLayout()
      this.storeLayout(null)
      // #endif
      this.positions = {}
      this.zoom = 1
      this.chosenEdge = ''
      this.portSource = ''
    },
    selectPort(id) { if (!this.suppressClick) { this.portSource = id; this.chosenEdge = '' } },
    finishPort(to) {
      if (this.suppressClick) return
      if (this.portSource) this.$emit('connect', this.portSource, to)
      this.portSource = ''
    },
    // #ifdef H5
    restoreLayout() {
      if (!this.layoutKey) return
      try {
        const positions = JSON.parse(localStorage.getItem(layoutStoragePrefix + this.layoutKey))
        if (!positions || typeof positions !== 'object') return
        this.positions = Object.fromEntries(this.tasks.flatMap(({ taskId }) => {
          const point = positions[taskId]
          return Number.isFinite(point?.x) && Number.isFinite(point?.y) && point.x >= minimumPosition && point.y >= minimumPosition
            ? [[taskId, { x: point.x, y: point.y }]]
            : []
        }))
      } catch (_) {
        // A blocked or invalid storage entry falls back to automatic placement.
      }
    },
    storeLayout(positions) {
      if (!this.layoutKey) return
      try {
        const key = layoutStoragePrefix + this.layoutKey
        if (positions) localStorage.setItem(key, JSON.stringify(positions))
        else localStorage.removeItem(key)
      } catch (_) {
        uni.showToast({ title: '浏览器无法保存布局', icon: 'none' })
      }
    },
    finishLayout() {
      cancelAnimationFrame(this.layoutFrame)
      this.layoutFrame = 0
      if (this.layoutTarget) this.positions = this.layoutTarget
      this.layoutTarget = null
    },
    animateLayout(target, draggedId) {
      this.layoutTarget = target
      this.positions[draggedId] = target[draggedId]
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.finishLayout()
        return
      }
      if (this.layoutFrame) return
      let lastFrame = performance.now()
      const frame = now => {
        const weight = 1 - Math.exp(-Math.max(1, now - lastFrame) / 45)
        lastFrame = now
        const next = {}
        let pending = false
        for (const [id, destination] of Object.entries(this.layoutTarget)) {
          const position = this.positions[id]
          if (!position || Math.hypot(destination.x - position.x, destination.y - position.y) < 0.5) {
            next[id] = destination
            continue
          }
          next[id] = {
            x: position.x + (destination.x - position.x) * weight,
            y: position.y + (destination.y - position.y) * weight
          }
          pending = true
        }
        this.positions = next
        this.layoutFrame = pending ? requestAnimationFrame(frame) : 0
        if (!pending) this.layoutTarget = null
      }
      this.layoutFrame = requestAnimationFrame(frame)
    },
    beginDrag(event) {
      if (event.button !== 0 || !event.isPrimary || this.stopDrag) return
      const handle = event.target.closest('.node-body, .outbound')
      if (!handle) return
      const board = event.currentTarget
      const id = handle.closest('[data-node]').dataset.node
      this.finishLayout()
      const { nodes } = this.diagram
      const node = nodes.find(item => item.task.taskId === id)
      if (!node) return
      const fromPort = handle.classList.contains('outbound')
      const neighbors = fromPort ? [] : nodes.filter(item => item !== node)
      const { clientX, clientY, pointerId } = event
      const zoom = this.zoom
      let moved = false
      const pointerMove = next => {
        if (next.pointerId !== pointerId) return
        const dx = next.clientX - clientX
        const dy = next.clientY - clientY
        if (!moved && Math.hypot(dx, dy) < 4) return
        moved = true
        if (fromPort) {
          this.selectPort(id)
          const x = node.x + nodeWidth
          const y = node.y + nodeHeight / 2
          this.pointer = [x, y, x + dx / zoom, y + dy / zoom]
        } else {
          if (!this.draggingId) {
            this.draggingId = id
            this.positions = Object.fromEntries(nodes.map(({ task, x, y }) => [task.taskId, { x, y }]))
          }
          const x = Math.max(minimumPosition, node.x + dx / zoom)
          const y = Math.max(minimumPosition, node.y + dy / zoom)
          const alignX = closestAlignment(neighbors, 'x', x, snapDistance / zoom)
          const alignY = closestAlignment(neighbors, 'y', y, snapDistance / zoom)
          this.alignment = { x: alignX, y: alignY }
          this.animateLayout(arrangeAround(id, { x: alignX ?? x, y: alignY ?? y }, neighbors), id)
        }
      }
      const stop = () => {
        window.removeEventListener('pointermove', pointerMove)
        window.removeEventListener('pointerup', pointerUp)
        window.removeEventListener('pointercancel', pointerCancel)
        window.removeEventListener('blur', stop)
        if (fromPort && moved) this.portSource = ''
        this.pointer = null
        this.alignment = { x: null, y: null }
        this.draggingId = ''
        this.stopDrag = null
      }
      const pointerCancel = next => { if (next.pointerId === pointerId) stop() }
      const pointerUp = next => {
        if (next.pointerId !== pointerId) return
        stop()
        if (!moved) return
        this.suppressClick = true
        setTimeout(() => { this.suppressClick = false }, 0)
        if (!fromPort) {
          this.storeLayout(this.layoutTarget || this.positions)
          return
        }
        const element = document.elementFromPoint(next.clientX, next.clientY)
        const target = element?.closest('[data-node]')
        if (!board.contains(target)) return
        const to = target.dataset.node
        if (to !== id && this.tasks.some(task => task.taskId === to && this.canReceive(task))) this.$emit('connect', id, to)
      }
      this.stopDrag = stop
      window.addEventListener('pointermove', pointerMove)
      window.addEventListener('pointerup', pointerUp)
      window.addEventListener('pointercancel', pointerCancel)
      window.addEventListener('blur', stop)
    },
    // #endif
  }
}
</script>

<style scoped>
.graph{min-width:0;display:flex;flex-direction:column;border-inline:1px solid #dce5dd}
.graph-heading,.graph-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:9px;padding:12px 14px}
.graph-heading{border-bottom:1px solid #dce5dd}
.graph-title{display:block;font-size:15px;font-weight:740}
.graph-tip,.graph-footer,.node-meta{font-size:11px;color:#536862}
.graph-tip{display:block;margin-top:3px}
.graph-footer{border-top:1px solid #dce5dd}
.tools{display:flex;gap:5px;flex-wrap:wrap}
.graph-button{margin:0;padding:3px 9px;font-size:12px;line-height:26px;border:1px solid #dce5dd;border-radius:7px;color:#185c49;background:white}
.graph-button.strong{background:#185c49;color:white}
.graph-button::after,.node-body::after,.port::after,.edge::after{border:0}
.viewport{flex:1;overflow:auto;min-height:435px;max-height:65vh;background:#f2f6f0 radial-gradient(#b9c9be 1px,transparent 1px) 0 0/17px 17px}
.scaled{position:relative;min-width:100%}
.board{position:absolute;transform-origin:top left}
.alignment-guide{position:absolute;z-index:1;pointer-events:none}
.alignment-guide.vertical{top:0;bottom:0;border-left:1px dashed #348164}
.alignment-guide.horizontal{left:0;right:0;border-top:1px dashed #348164}
.node{position:absolute;width:148px;height:86px;background:white;border:1px solid #c8dacd;border-radius:12px;box-shadow:0 4px 12px #21483b12}
.node.active{border-color:#1f795c;box-shadow:0 0 0 2px #b7deca}
.node.dragging{z-index:3;box-shadow:0 12px 28px #21483b33}
.node.dragging .node-body{cursor:grabbing}
.node-body{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:3px;width:100%;height:100%;margin:0;padding:8px 10px;background:transparent;line-height:1.35;text-align:left;cursor:grab;touch-action:none;user-select:none}
.node-title{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;font-weight:750}
.state{font-size:10px;border-radius:4px;padding:2px 6px;background:#edf0ee;color:#435953}
.state[data-state="approved"],.state[data-state="ready"]{background:#ddf0e3;color:#1b6349}
.state[data-state="waiting"],.state[data-state="pending_review"],.state[data-state="recheck"],.state[data-state="scheduled"]{background:#f9eddb;color:#81430b}
.state[data-state="in_progress"]{background:#e4effa;color:#285581}
.port{position:absolute;top:35px;width:16px;height:16px;margin:0;padding:0;border-radius:50%;z-index:2;border:2px solid white;background:#348164;touch-action:none}
.port.outbound{right:-8px;cursor:crosshair}.port.inbound{left:-8px;background:white;border:3px solid #348164}
.port:hover,.port:focus-visible{outline:3px solid #b7deca}
.edge{position:absolute;z-index:0;transform-origin:0 50%;height:14px;margin:-7px 0 0;padding:0;background:transparent;border:0;color:#588b73;border-radius:0}
.edge.pending{color:#a87840}.edge.chosen,.edge:hover{color:#155e49}
.stroke{position:absolute;left:0;right:0;top:6px;border-top:2px solid currentColor}
.pending .stroke{border-top-style:dashed}.chosen .stroke{border-top-width:3px}
.stroke::after{content:'';position:absolute;right:0;top:-5px;border-left:7px solid currentColor;border-top:4px solid transparent;border-bottom:4px solid transparent}
.ghost{pointer-events:none}
.empty{display:block;padding:24px;font-size:13px;color:#536862}
</style>
