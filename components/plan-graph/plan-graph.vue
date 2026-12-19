<template>
  <view ref="graph" class="graph">
    <view class="graph-heading">
      <view><text class="graph-title">工作网络</text><text class="graph-tip save-status" :class="{warning: saveStatus === 'error'}" aria-live="polite">{{ saveLabel }}</text></view>
      <view class="tools">
        <button class="graph-button" :disabled="!undoStack.length" @click="undoLayout">撤销</button>
        <button class="graph-button" :disabled="!redoStack.length" @click="redoLayout">重做</button>
        <button class="graph-button strong" :disabled="!tasks.length" @click="organize">整理布局</button>
        <slot name="actions" />
      </view>
    </view>
    <view class="graph-controls">
      <view class="graph-search">
        <input v-model="query" placeholder="搜索任务" aria-label="搜索任务" @focus="searchOpen = true" @input="searchOpen = true"
          />
        <view v-if="searchOpen && query.trim()" class="graph-results">
          <button v-for="task in matches" :key="task.taskId" class="graph-result" @click="locate(task)">{{ task.title }}</button>
          <text v-if="!matches.length" class="graph-no-result">没有匹配的任务</text>
        </view>
      </view>
      <button class="graph-button snap-switch" :aria-pressed="snapEnabled" @click="snapEnabled = !snapEnabled">{{ snapEnabled ? '吸附已开启' : '吸附已关闭' }}</button>
    </view>
    <view class="graph-stage">
    <view ref="viewport" class="viewport" :class="{panning}" tabindex="0" aria-label="任务画布，拖动空白平移，拖动端口建立依赖">
      <view class="scaled" :style="{ width: Math.ceil(diagram.width * zoom + 192) + 'px', height: Math.ceil(diagram.height * zoom + 144) + 'px' }">
        <view ref="board" class="board" :style="{ width: diagram.width + 'px', height: diagram.height + 'px', transform: 'scale(' + zoom + ')' }">
          <button v-for="edge in diagram.edges" :key="edge.id" class="edge" :class="{pending: edge.pending, chosen: chosenEdge === edge.id, related: selectedId === edge.fromId || selectedId === edge.target.taskId}"
            :style="edge.style" :aria-label="edge.label" @click="choose(edge)">
            <view class="stroke" />
          </button>
          <view v-if="previewStyle" class="edge ghost" :style="previewStyle"><view class="stroke" /></view>
          <view v-if="alignment.x !== null" class="alignment-guide vertical" :style="{ left: (alignment.x + nodeWidth / 2) + 'px' }" aria-hidden="true" />
          <view v-if="alignment.y !== null" class="alignment-guide horizontal" :style="{ top: (alignment.y + nodeHeight / 2) + 'px' }" aria-hidden="true" />
          <view v-for="node in diagram.nodes" :key="node.task.taskId" class="node" :class="{active: selectedId === node.task.taskId || portSource === node.task.taskId, dragging: draggingId === node.task.taskId, located: locatedId === node.task.taskId}"
            :style="{ left: node.x + 'px', top: node.y + 'px' }" :data-node="node.task.taskId">
            <button v-if="editable && canReceive(node.task)" class="port inbound" :data-target="node.task.taskId" aria-label="接收前置任务" @click.stop="finishPort(node.task.taskId)" />
            <button class="node-body" @click="select(node.task.taskId)" @dblclick="$emit('open', node.task.taskId)">
              <view class="node-top">
                <text class="state" :data-state="node.task.status">{{ statusLabels[node.task.status] || node.task.status }}</text>
                <text class="node-date">{{ shortDate(node.task.dueAt) }}</text>
              </view>
              <text class="node-title">{{ node.task.title }}</text>
              <view class="node-owner">
                <member-avatar :src="avatars[node.task.assigneeUid]" :name="names[node.task.assigneeUid]" :size="17" />
                <text class="node-meta">{{ names[node.task.assigneeUid] || '待分配' }}</text>
              </view>
            </button>
            <button v-if="editable" class="port outbound" :aria-label="'从 ' + node.task.title + ' 添加依赖'" @click.stop="selectPort(node.task.taskId)" />
          </view>
          <text v-if="!tasks.length" class="empty">新建任务后，节点会出现在画布上。</text>
        </view>
      </view>
    </view>
      <view class="zoom-tools">
        <button class="graph-button zoom-step" aria-label="缩小" :disabled="zoom <= 0.35" @click="setZoom(zoom - 0.15)">−</button>
        <button class="graph-button zoom-value" aria-label="重置缩放为 100%" @click="setZoom(1)">{{ Math.round(zoom * 100) }}%</button>
        <button class="graph-button zoom-step" aria-label="放大" :disabled="zoom >= 2" @click="setZoom(zoom + 0.15)">＋</button>
        <button class="graph-button" :disabled="!tasks.length" @click="fit">适应画布</button>
      </view>
    </view>
    <view v-if="portSource || selectedEdge" class="graph-footer">
      <text v-if="portSource">请选择后续任务的左侧端口</text>
      <template v-if="selectedEdge">
        <text>{{ selectedEdge.label }}</text>
        <button v-if="editable && canReceive(selectedEdge.target)" class="graph-button" @click="remove">断开连线</button>
      </template>
    </view>
    <view class="graph-legend"><text>前置 → 后续</text><text>虚线 · 前置未通过</text><text>拖动空白处平移</text></view>
  </view>
</template>

<script>
import { orderTaskLayers, taskLayers } from '@/services/task-network.mjs'
import { statusLabels, formatTime } from '@/services/project.js'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'

const nodeWidth = 204
const nodeHeight = 102
const columnGap = 92
const rowGap = 44
const inset = 28
const snapDistance = 10
const nodeSpacing = 20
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
  components: { MemberAvatar },
  props: {
    tasks: { type: Array, required: true },
    names: { type: Object, required: true },
    avatars: { type: Object, default: () => ({}) },
    layoutKey: { type: String, default: '' },
    selectedId: { type: String, default: '' },
    editable: { type: Boolean, default: false }
  },
  emits: ['select', 'open', 'connect', 'disconnect'],
  data() {
    return {
      statusLabels, nodeWidth, nodeHeight, positions: {}, alignment: { x: null, y: null },
      zoom: 1, chosenEdge: '', portSource: '', pointer: null, stopDrag: null, suppressClick: false,
      draggingId: '', layoutTarget: null, layoutFrame: 0, undoStack: [], redoStack: [],
      query: '', searchOpen: false, locatedId: '', snapEnabled: true, panning: false, saveStatus: 'auto'
    }
  },
  computed: {
    matches() {
      const query = this.query.trim().toLocaleLowerCase()
      return query ? this.tasks.filter(task => task.title.toLocaleLowerCase().includes(query)).slice(0, 8) : []
    },
    saveLabel() {
      if (this.draggingId) return '正在调整布局'
      return { auto: '自动布局', saved: '布局已保存在此浏览器', error: '布局未保存' }[this.saveStatus]
    },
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
    this.element('viewport')?.addEventListener('pointerdown', this.beginDrag)
    this.element('graph')?.addEventListener('keydown', this.onCanvasKey)
    // #endif
  },
  beforeUnmount() {
    // #ifdef H5
    this.element('viewport')?.removeEventListener('pointerdown', this.beginDrag)
    this.element('graph')?.removeEventListener('keydown', this.onCanvasKey)
    this.stopDrag?.()
    cancelAnimationFrame(this.layoutFrame)
    // #endif
  },
  methods: {
    shortDate(timestamp) { return Number.isFinite(timestamp) ? formatTime(timestamp).slice(5) : '未设截止' },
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
    element(name) { return this.$refs[name]?.$el || this.$refs[name] },
    focusSearch() {
      // #ifdef H5
      this.element('graph')?.querySelector('.graph-search input')?.focus()
      // #endif
    },
    locate(task) {
      if (!task) return
      this.select(task.taskId)
      this.query = task.title
      this.searchOpen = false
      this.locatedId = task.taskId
      this.$nextTick(() => {
        const node = this.diagram.nodes.find(item => item.task.taskId === task.taskId)
        if (node) this.centerView(node.x + nodeWidth / 2, node.y + nodeHeight / 2)
      })
    },
    centerView(x, y, smooth = true) {
      // #ifdef H5
      const viewport = this.element('viewport')
      const board = this.element('board')
      if (!viewport || !board) return
      const motion = smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      viewport.scrollTo({
        left: board.offsetLeft + x * this.zoom - viewport.clientWidth / 2,
        top: board.offsetTop + y * this.zoom - viewport.clientHeight / 2,
        behavior: motion ? 'smooth' : 'instant'
      })
      // #endif
    },
    setZoom(value) {
      const viewport = this.element('viewport')
      const board = this.element('board')
      if (!viewport || !board || this.stopDrag) return
      const x = (viewport.scrollLeft + viewport.clientWidth / 2 - board.offsetLeft) / this.zoom
      const y = (viewport.scrollTop + viewport.clientHeight / 2 - board.offsetTop) / this.zoom
      this.zoom = Math.max(0.35, Math.min(2, Math.round(value * 100) / 100))
      this.$nextTick(() => this.centerView(x, y, false))
    },
    fit() {
      const viewport = this.element('viewport')
      if (!viewport || this.stopDrag) return
      this.zoom = Math.max(0.35, Math.min(1, (viewport.clientWidth - 48) / this.diagram.width, (viewport.clientHeight - 76) / this.diagram.height))
      this.$nextTick(() => this.centerView(this.diagram.width / 2, this.diagram.height / 2, false))
    },
    organize() {
      // #ifdef H5
      this.stopDrag?.()
      this.finishLayout()
      if (Object.keys(this.positions).length) this.rememberLayout(this.positions)
      this.storeLayout(null)
      // #endif
      this.positions = {}
      this.chosenEdge = ''
      this.portSource = ''
      this.locatedId = ''
      this.$nextTick(this.fit)
    },
    undoLayout() {
      if (this.stopDrag || !this.undoStack.length) return
      this.finishLayout()
      this.redoStack.push(this.positions)
      this.positions = this.undoStack.pop()
      this.storeLayout(Object.keys(this.positions).length ? this.positions : null)
    },
    redoLayout() {
      if (this.stopDrag || !this.redoStack.length) return
      this.finishLayout()
      this.undoStack.push(this.positions)
      this.positions = this.redoStack.pop()
      this.storeLayout(Object.keys(this.positions).length ? this.positions : null)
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
        if (Object.keys(this.positions).length) this.saveStatus = 'saved'
      } catch (_) {
        this.saveStatus = 'error'
      }
    },
    storeLayout(positions) {
      if (!this.layoutKey) { this.saveStatus = 'error'; return }
      try {
        const key = layoutStoragePrefix + this.layoutKey
        if (positions) localStorage.setItem(key, JSON.stringify(positions))
        else localStorage.removeItem(key)
        this.saveStatus = positions ? 'saved' : 'auto'
      } catch (_) {
        this.saveStatus = 'error'
      }
    },
    rememberLayout(positions) {
      this.undoStack = [...this.undoStack.slice(-29), positions]
      this.redoStack = []
    },
    onCanvasKey(event) {
      if (event.target.closest('.graph-search')) {
        if (event.key === 'Enter') this.locate(this.matches[0])
        if (event.key === 'Escape') this.searchOpen = false
        return
      }
      if (event.target.closest('input,textarea,[contenteditable]')) return
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return
      event.preventDefault()
      if (event.shiftKey) this.redoLayout()
      else this.undoLayout()
    },
    beginPan(event) {
      const viewport = event.currentTarget
      viewport.focus({ preventScroll: true })
      const { clientX, clientY, pointerId } = event
      const { scrollLeft, scrollTop } = viewport
      const move = next => {
        if (next.pointerId !== pointerId) return
        this.panning = true
        viewport.scrollLeft = scrollLeft - (next.clientX - clientX)
        viewport.scrollTop = scrollTop - (next.clientY - clientY)
      }
      const stop = next => {
        if (next?.pointerId != null && next.pointerId !== pointerId) return
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', stop)
        window.removeEventListener('pointercancel', stop)
        window.removeEventListener('blur', stop)
        this.panning = false
        this.stopDrag = null
      }
      this.stopDrag = stop
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', stop)
      window.addEventListener('pointercancel', stop)
      window.addEventListener('blur', stop)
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
      this.searchOpen = false
      const handle = event.target.closest('.node-body, .outbound')
      if (!handle) {
        if (!event.target.closest('button,uni-button,.node,.edge') && event.pointerType === 'mouse') this.beginPan(event)
        return
      }
      const board = this.element('board')
      const id = handle.closest('[data-node]').dataset.node
      this.finishLayout()
      const priorPositions = { ...this.positions }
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
          const alignX = this.snapEnabled ? closestAlignment(neighbors, 'x', x, snapDistance / zoom) : null
          const alignY = this.snapEnabled ? closestAlignment(neighbors, 'y', y, snapDistance / zoom) : null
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
          this.rememberLayout(priorPositions)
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
.graph{min-width:0;display:flex;flex-direction:column;border:1px solid var(--line);border-radius:13px;background:#fff}
.graph-heading,.graph-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:9px;padding:13px 16px}
.graph-heading{border-radius:13px 13px 0 0;background:#fff}
.graph-title{display:block;font-size:15px;font-weight:740;color:var(--ink)}
.graph-tip,.graph-footer,.node-meta{font-size:11px;color:var(--muted)}
.graph-tip{display:block;margin-top:3px}
.graph-stage{position:relative;min-width:0}
.graph-stage .zoom-tools{position:absolute;z-index:4;bottom:13px;left:13px;padding:4px;background:#fffffff0;border:1px solid var(--line);border-radius:11px;box-shadow:0 5px 18px #28463715}
.graph-stage .zoom-tools .graph-button{padding-block:1px}
.graph-legend{display:flex;gap:8px 15px;flex-wrap:wrap;padding:9px 13px;border-radius:0 0 13px 13px;border-top:1px solid var(--border-soft);background:var(--page);color:#40544e;font-size:11px}
.graph-legend>text:last-child{margin-left:auto}
.graph-footer{border-top:1px solid var(--line);background:#fbfdfb}
.graph-controls,.zoom-tools{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.graph-controls{padding:0 16px 12px;border-bottom:1px solid #deebe3}
.graph-search{position:relative;flex:1;min-width:130px}
.graph-search input{height:34px;box-sizing:border-box;padding:0 10px;background:#f4faf6;border:1px solid #d4e5d9;border-radius:9px;font-size:12px;color:#254539}
.graph-search:focus-within input{border-color:#58a77e}
.graph-results{position:absolute;z-index:6;inset:calc(100% + 5px) 0 auto;padding:4px;background:#fff;border:1px solid #d4e5d9;border-radius:10px;box-shadow:0 12px 22px #25453920}
.graph-result,.graph-no-result{display:block;margin:0;padding:6px 9px;text-align:left;font-size:12px;line-height:1.5;color:#254539}
.graph-result{background:transparent}
.graph-result:hover,.graph-result:focus-visible{background:#e6f4eb}
.graph-result::after{border:0}
.snap-switch[aria-pressed="true"]{background:#e5f4ea;color:#216345}
.zoom-step{min-width:32px;padding-inline:5px}
.zoom-value{min-width:50px;font-variant-numeric:tabular-nums}
.save-status{color:#376c51}
.save-status.warning{color:#9c4d31}
.graph-button:focus-visible,.viewport:focus-visible{outline:2px solid #44986f;outline-offset:-2px}
.tools{display:flex;gap:6px;flex-wrap:wrap}
.graph-button{margin:0;padding:4px 11px;font-size:12px;line-height:26px;border:1px solid var(--accent-border);border-radius:9px;color:var(--accent-strong);background:#fff}
.graph-button.strong{background:var(--accent);border-color:var(--accent);color:#fff;box-shadow:0 6px 16px -8px rgba(47,158,104,.5)}
.graph-button::after,.node-body::after,.port::after,.edge::after{border:0}
.viewport{flex:1;overflow:auto;cursor:grab;user-select:none;min-height:435px;max-height:65vh;background:var(--canvas)}
.viewport.panning,.viewport.panning .node-body{cursor:grabbing}
.scaled{
  position:relative;
  min-width:100%;
  min-height:100%;
  background:radial-gradient(circle,rgba(43,96,70,.17) 1px,transparent 1.2px) 0 0 / 20px 20px,var(--canvas);
}
.board{position:absolute;left:96px;top:72px;transform-origin:top left}
.alignment-guide{position:absolute;z-index:1;pointer-events:none}
.alignment-guide.vertical{top:0;bottom:0;border-left:1px dashed #3fb97a}
.alignment-guide.horizontal{left:0;right:0;border-top:1px dashed #3fb97a}
.node{
  position:absolute;
  z-index:1;
  width:148px;
  height:86px;
  background:#f6fbf7;
  border:1px solid rgba(255,255,255,.82);
  border-radius:13px;
  box-shadow:0 1px 3px rgba(26,64,42,.15),0 10px 24px -13px rgba(26,64,42,.32);
}
@supports ((backdrop-filter:blur(16px)) or (-webkit-backdrop-filter:blur(16px))){
  .node{
    background:rgba(255,255,255,.15);
    -webkit-backdrop-filter:blur(16px);
    backdrop-filter:blur(16px);
  }
}
.node.located{outline:2px dashed #4f9b70;outline-offset:5px}
.node.active{box-shadow:0 0 0 2px #367e5a,0 10px 24px -13px rgba(26,64,42,.32)}
.node.dragging{z-index:3;box-shadow:0 0 0 2px #367e5a,0 14px 32px -12px rgba(31,44,38,.42)}
.node.dragging .node-body{cursor:grabbing}
.node-body{display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:2px;width:100%;height:100%;margin:0;padding:9px 12px;background:transparent;line-height:1.35;text-align:left;cursor:grab;touch-action:none;user-select:none}
.node-top{display:flex;align-items:center;justify-content:space-between;width:100%;gap:4px}
.node-date{color:#40544e;font-size:12px;font-variant-numeric:tabular-nums;white-space:nowrap}
.node-title{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow:hidden;overflow-wrap:anywhere;width:100%;max-width:100%;font-size:15px;font-weight:720;line-height:1.18;color:#172622}
.node-owner{display:flex;align-items:center;gap:5px;max-width:100%;min-width:0}
.node-owner .node-meta{flex:1;min-width:0;color:#40544e;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.state{font-size:11px;border-radius:4px;padding:1px 5px;background:var(--state-neutral-bg);color:var(--state-neutral-ink);font-weight:680;white-space:nowrap}
.state[data-state="approved"]{background:var(--state-pass-bg);color:var(--state-pass-ink)}
.state[data-state="ready"],.state[data-state="in_progress"]{background:var(--state-active-bg);color:var(--state-active-ink)}
.state[data-state="waiting"],.state[data-state="scheduled"]{background:var(--state-wait-bg);color:var(--state-wait-ink)}
.state[data-state="pending_review"],.state[data-state="recheck"]{background:var(--state-review-bg);color:var(--state-review-ink)}
.state[data-state="changes_requested"]{background:var(--state-changes-bg);color:var(--state-changes-ink)}
.port{position:absolute;top:calc(50% - 9px);width:18px;height:18px;margin:0;padding:0;border-radius:50%;z-index:2;border:3px solid var(--paper);background:var(--port);box-shadow:0 0 0 1px var(--port);touch-action:none}
.port.outbound{right:-9px;cursor:crosshair}.port.inbound{left:-9px;background:var(--paper);border:3px solid var(--port)}
.port:hover,.port:focus-visible{box-shadow:0 0 0 4px var(--glow);background:var(--accent)}
.edge{position:absolute;z-index:0;transform-origin:0 50%;height:14px;margin:-7px 0 0;padding:0;background:transparent;border:0;color:var(--edge);border-radius:0}
.edge.pending{color:var(--waiting-edge)}.edge.chosen,.edge:hover{color:var(--accent)}
.stroke{position:absolute;left:0;right:0;top:6px;border-top:2px solid currentColor}
.pending .stroke{border-top-style:dashed}.chosen .stroke{border-top-width:3px}
.stroke::after{content:'';position:absolute;right:0;top:-5px;border-left:7px solid currentColor;border-top:4px solid transparent;border-bottom:4px solid transparent}
.ghost{pointer-events:none}
.empty{display:block;padding:24px;font-size:13px;color:var(--muted)}
</style>
