<template>
  <view ref="graph" class="graph-panel" :class="{ tracing, 'has-selected-edge': selectedEdge }">
    <view class="graph-heading">
      <view class="graph-title"><text class="network-title">工作网络</text><span>{{ tasks.length }} 项任务 · {{ diagram.edges.length - diagram.referenceCount }} 条依赖<template v-if="diagram.referenceCount"> · {{ diagram.referenceCount }} 条标记</template></span></view>
      <view class="graph-tools">
        <view class="tool-group">
          <button id="trace" :aria-pressed="tracing" :disabled="!selectedId" @click="tracing = !tracing">追踪依赖</button>
          <button :disabled="!tasks.length" @click="organize">整理布局</button>
          <button id="toggle-details" aria-controls="workbench-task-pane" :aria-expanded="paneOpen" @click="$emit('toggle')">任务面板</button>
        </view>
        <button v-if="manager" id="new-task" class="primary" :disabled="!editable" @click="$emit('create')">＋ 新建任务</button>
      </view>
    </view>
    <view ref="stage" class="graph-stage" :data-effect="effects[effect].id" :style="{ '--node-width': nodeWidth + 'px', '--node-height': nodeHeight + 'px' }">
      <view class="graph-art" aria-hidden="true">
        <i class="graph-haze"></i><view class="graph-contours"><i></i><i></i><i></i></view>
      </view>
    <view id="graph-scroll" ref="viewport" @dblclick="onBlank" class="viewport" :class="{panning}" tabindex="0" aria-label="任务画布，拖动空白平移，拖动端口建立依赖">
      <view class="scaled" :style="{ width: Math.ceil(diagram.width * zoom + 192) + 'px', height: Math.ceil(diagram.height * zoom + 144) + 'px' }">
        <view ref="board" class="board" :style="{ width: diagram.width + 'px', height: diagram.height + 'px', transform: 'scale(' + zoom + ')' }">
          <svg id="edges" role="group" aria-label="前置关系与关联标记">
            <g v-for="edge in diagram.edges" :key="edge.id" class="graph-edge edge" :class="{'edge-reference':edge.reference, 'edge-waiting':edge.pending, 'on-path':!edge.reference && path.has(edge.fromId) && path.has(edge.target.taskId)}"
              role="button" tabindex="0" :aria-pressed="chosenEdge === edge.id" :aria-label="edge.label" @click.stop="choose(edge)" @keydown.enter.prevent="choose(edge)" @keydown.space.prevent="choose(edge)">
              <path class="edge-stroke" :d="edge.curve" />
              <path class="edge-arrow" :d="edge.arrow" />
              <path class="edge-hit" :d="edge.curve" pointer-events="stroke" />
            </g>
            <path id="edge-preview" :d="previewStyle" :data-kind="connection.kind"
              :data-validity="portTarget ? (connection.error ? 'invalid' : 'valid') : null" />
          </svg>
          <view v-if="alignment.x !== null" class="alignment-guide vertical" :style="{ left: (alignment.x + nodeWidth / 2) + 'px' }" aria-hidden="true" />
          <view v-if="alignment.y !== null" class="alignment-guide horizontal" :style="{ top: (alignment.y + nodeHeight / 2) + 'px' }" aria-hidden="true" />
          <view v-for="node in diagram.nodes" :key="node.task.taskId" class="node" :class="[node.task.status, {'on-path':path.has(node.task.taskId), selected: selectedId === node.task.taskId || portSource === node.task.taskId, 'edge-endpoint': edgeEndpoints.includes(node.task.taskId), dragging: draggingId === node.task.taskId, located: locatedId === node.task.taskId}]"
            :style="{ left: node.x + 'px', top: node.y + 'px' }" :data-node="node.task.taskId">
            <button v-if="manager" class="port in inbound"
              :class="{ locked: !canReceive(node.task), connecting: portTarget === node.task.taskId && !connection.error, 'invalid-target': portTarget === node.task.taskId && connection.error }"
              :data-target="node.task.taskId" :disabled="!editable" :title="inboundLabel(node.task)"
              :aria-label="inboundLabel(node.task)"
              @pointerenter="hoverPort(node.task.taskId)" @pointerleave="hoverPort('')" @focus="hoverPort(node.task.taskId)" @blur="hoverPort('')" @click.stop="finishPort(node.task.taskId)" />
            <span v-else-if="node.task.prerequisiteIds?.length" class="port in port-readonly" aria-hidden="true"></span>
            <button class="node-body" :title="node.task.title" @click="select(node.task.taskId)" @dblclick.stop="open(node.task.taskId)">
              <text class="node-title">{{ node.task.title }}</text>
              <view class="node-status">
                <text class="tag" :class="node.task.status" :data-state="node.task.status">{{ statusLabels[node.task.status] || node.task.status }}</text>
                <text v-if="node.task.status === 'recheck' && node.task.blockingTaskIds?.length" class="node-blocked">等待前置</text>
              </view>
              <view class="node-footer">
                <view class="person">
                  <member-avatar v-if="node.task.assigneeUid" :src="avatars[node.task.assigneeUid]" :name="names[node.task.assigneeUid]" :size="17" tone="workbench" />
                  <text class="node-meta">{{ names[node.task.assigneeUid] || '待分配' }}</text>
                </view>
                <text class="node-date" :class="{ 'is-overdue': node.task.overdue }"
                  :title="node.task.dueAt != null ? '截止 ' + formatTime(node.task.dueAt) : undefined">
                  {{ node.task.overdue ? '逾期 · ' : '' }}{{ shortDate(node.task.dueAt) }}
                </text>
              </view>
            </button>
            <button v-if="editable" class="port out outbound" :aria-label="'从 ' + node.task.title + ' 添加依赖'" @click.stop="selectPort(node.task.taskId)" />
          </view>
          <text v-if="!tasks.length" class="empty">新建任务后，节点会出现在画布上。</text>
        </view>
      </view>
    </view>
      <view class="canvas-dock" role="group" aria-label="画布工具">
        <component :is="'button'" type="button" id="fit" class="wb-control is-quiet" @click="toggleFit">{{ canResetFit ? '还原 100%' : '适应画布' }}</component>
        <view class="zoom-tools" role="group" aria-label="画布缩放">
          <component :is="'button'" type="button" class="wb-control is-quiet zoom-step" aria-label="缩小画布" :disabled="zoom <= .35" @click="setZoom(zoom - .1)">−</component>
          <component :is="'button'" type="button" class="wb-control is-quiet zoom-value" :aria-label="'当前缩放 ' + zoomPercent + '%，恢复 100%'" @click="setZoom(1)">{{ zoomPercent }}%</component>
          <component :is="'button'" type="button" class="wb-control is-quiet zoom-step" aria-label="放大画布" :disabled="zoom >= 2" @click="setZoom(zoom + .1)">+</component>
        </view>
        <component :is="'button'" type="button" class="wb-control is-quiet canvas-effect" :aria-label="'画布浮层：' + effects[effect].name + '，切换到' + effects[nextEffect].name"
          :title="'切换到' + effects[nextEffect].name" @click="cycleEffect">浮层 · {{ effects[effect].name }}</component>
      </view>
      <button class="minimap" type="button" aria-label="在小地图定位画布" @click="minimapNavigate">
        <b v-for="node in diagram.nodes" :key="node.task.taskId" :class="{current:node.task.taskId === selectedId}" :style="mapRect(96+node.x*zoom,72+node.y*zoom,nodeWidth*zoom,nodeHeight*zoom)"></b>
        <i :style="mapRect(frame.x,frame.y,frame.width,frame.height)"></i>
      </button>
      <view v-if="notice || graphNotice || portSource && connection.error" id="graph-notice" class="error" role="status">
        {{ portSource && connection.error || graphNotice || notice }}
      </view>
      <view v-if="selectedEdge || portSource" class="edge-selection">
        <span>{{ selectedEdge?.label || connection.warning || (portTarget && !connection.error ? '松手或点击端口即可连接' : '请选择后续任务的左侧端口') }}</span>
        <button v-if="selectedEdge && editable && (selectedEdge.reference || canReceive(selectedEdge.target))" class="danger" @click="remove">{{ selectedEdge.reference ? '移除标记' : '断开连线' }}</button>
      </view>
    </view>
    <view class="graph-footer">
      <view class="graph-legend"><span><i></i> 前置 → 后续</span><span><i class="waiting-line"></i> 前置未通过</span><span v-if="diagram.referenceCount"><i class="reference-line"></i> 关联标记</span></view>
      <view class="layout-actions">
        <button class="wb-control is-quiet" title="撤销上一次拖动卡片或整理布局" :disabled="!undoStack.length" @click="undoLayout">撤销布局</button>
        <button class="wb-control is-quiet" title="重新应用刚撤销的布局" :disabled="!redoStack.length" @click="redoLayout">重做布局</button>
        <button class="wb-control is-quiet" :aria-pressed="snapEnabled" @click="snapEnabled = !snapEnabled">{{ snapEnabled ? '吸附已开启' : '吸附已关闭' }}</button>
        <span aria-live="polite">{{ saveLabel }}</span>
      </view>
    </view>
  </view>
</template>

<script>
import { exampleLayout } from '@/services/example-projects.mjs'
import { acceptsDependencies, arrangeTaskPositions, checkCanvasLink, orderTaskLayers, taskEdgePath, taskLayers } from '@/services/task-network.mjs'
import { statusLabels, formatTime } from '@/services/project.js'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'

const nodeWidth = 212
const nodeHeight = 112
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
    const slot = positionBeside(node, occupied) || { x: node.x, y: Math.max(...occupied.map(item => item.y)) + nodeHeight + nodeSpacing }
    occupied.push(slot)
    positions[node.task.taskId] = slot
  }
  return positions
}

export default {
  components: { MemberAvatar },
  props: {
    tasks: { type: Array, required: true },
    names: { type: Object, required: true },
    avatars: { type: Object, default: () => ({}) },
    layoutKey: { type: String, default: '' },
    selectedId: { type: String, default: '' },
    manager: Boolean, paneOpen: Boolean,
    notice: { type: String, default: '' },
    editable: { type: Boolean, default: false }
  },
  emits: ['toggle','create','select', 'open', 'connect', 'disconnect'],
  data() {
    return {
      statusLabels, nodeWidth, nodeHeight, positions: {}, alignment: { x: null, y: null },
      tracing:false, frame:{x:0,y:0,width:0,height:0},
      effect: 0, graphNotice: '', portTarget: '', effects:[{id:'motion',name:'动态'},{id:'still',name:'静态'},{id:'off',name:'关闭'}],
      zoom: 1, fitActive: false, chosenEdge: '', portSource: '', pointer: null, stopDrag: null, suppressClick: false,
      draggingId: '', layoutTarget: null, layoutFrame: 0, undoStack: [], redoStack: [],
      locatedId: '', snapEnabled: true, panning: false, saveStatus: 'auto'
    }
  },
  computed: {
    path() {
      const ids = new Set([this.selectedId])
      if (!this.tracing) return ids
      for (const reverse of [false,true]) {
        const adjacent = new Map()
        for (const edge of this.diagram.edges) {
          if (edge.reference) continue
          const [a,b] = reverse ? [edge.target.taskId,edge.fromId] : [edge.fromId,edge.target.taskId]
          if (!adjacent.has(a)) adjacent.set(a, [])
          adjacent.get(a).push(b)
        }
        const queue = [this.selectedId]
        for (const id of queue) {
          for (const next of adjacent.get(id) || []) {
            if (!ids.has(next)) { ids.add(next); queue.push(next) }
          }
        }
      }
      return ids
    },
    saveLabel() {
      if (this.draggingId) return '正在调整布局'
      return { example: '示例布局', auto: '自动布局', saved: '布局已保存在此浏览器', error: '布局未保存' }[this.saveStatus]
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
          if (occupied.some(other => overlaps(position, other))) position = positionBeside(position, occupied) || { x: position.x, y: Math.max(...occupied.map(item => item.y)) + nodeHeight + nodeSpacing }
          occupied.push(position)
        }
        return { task: byId.get(id), ...position }
      }))
      const lookup = new Map(nodes.map(node => [node.task.taskId, node]))
      const edges = nodes.flatMap(to => {
        const prerequisites = new Set(to.task.prerequisiteIds || [])
        const incoming = [...new Set([...prerequisites, ...(to.task.referenceFromIds || [])])]
        return incoming.flatMap(fromId => {
          const from = lookup.get(fromId)
          if (!from) return []
          const reference = !prerequisites.has(fromId)
          const id = JSON.stringify(reference ? [fromId, to.task.taskId, 'reference'] : [fromId, to.task.taskId])
          const label = from.task.title + ' → ' + to.task.title + (reference ? ' · 关联标记，仅作记录' : '')
          return [{
            id, fromId, target: to.task, label, reference, pending: !reference && from.task.status !== 'approved',
            arrow: 'M ' + (to.x-4) + ' ' + (to.y+nodeHeight/2) + ' l -8 -4 v 8 Z',
            curve: this.edgePath(from, to, nodes)
          }]
        })
      })
      return {
        nodes, edges, referenceCount: edges.filter(edge => edge.reference).length,
        width: Math.max(360, ...nodes.map(node => node.x + nodeWidth + inset)),
        height: Math.max(420, ...nodes.map(node => node.y + nodeHeight + inset))
      }
    },
    selectedEdge() { return this.diagram.edges.find(edge => edge.id === this.chosenEdge) },
    edgeEndpoints() {
      return this.selectedEdge ? [this.selectedEdge.fromId, this.selectedEdge.target.taskId] : []
    },
    connection() {
      return this.portSource && this.portTarget ? checkCanvasLink(this.tasks, this.portSource, this.portTarget) : {}
    },
    zoomPercent() { return Math.round(this.zoom * 100) },
    canResetFit() { return this.fitActive && this.zoomPercent < 100 },
    nextEffect() { return (this.effect + 1) % this.effects.length },
    previewStyle() {
      if (this.portTarget && this.portSource) {
        const { nodes } = this.diagram
        const from = nodes.find(node => node.task.taskId === this.portSource)
        const to = nodes.find(node => node.task.taskId === this.portTarget)
        if (from && to && from !== to) return this.edgePath(from, to, nodes)
      }
      return this.pointer && taskEdgePath(...this.pointer)
    }
  },
  mounted() {
    this.restoreLayout()
    const effect = uni.getStorageSync('yx-canvas-effect')
    if ([0, 1, 2].includes(effect)) this.effect = effect
    // #ifdef H5
    else if (matchMedia('(prefers-reduced-motion: reduce)').matches) this.effect = 1
    const stage = this.element('stage')
    const viewport = this.element('viewport')
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(entries => {
        this.measure()
        // Scrollbars change the visible frame without resizing the canvas stage.
        if (this.fitActive && entries.some(entry => entry.target === stage)) this.fit()
      })
      this.observer.observe(stage)
      this.observer.observe(viewport)
    }
    this.measure()
    viewport.addEventListener('scroll', this.measure)
    viewport.addEventListener('wheel', this.wheel, {passive:false})
    this.$nextTick(this.fit)
    // Read the native event so uni-app's event wrapper doesn't hide the pointer fields.
    this.element('viewport')?.addEventListener('pointerdown', this.beginDrag)
    this.element('graph')?.addEventListener('keydown', this.onCanvasKey)
    // #endif
  },
  beforeUnmount() {
    // #ifdef H5
    this.observer?.disconnect()
    this.element('viewport')?.removeEventListener('scroll', this.measure)
    this.element('viewport')?.removeEventListener('wheel', this.wheel)
    this.element('viewport')?.removeEventListener('pointerdown', this.beginDrag)
    this.element('graph')?.removeEventListener('keydown', this.onCanvasKey)
    this.stopDrag?.()
    cancelAnimationFrame(this.layoutFrame)
    // #endif
  },
  methods: {
    formatTime,
    onBlank(event) {
      if (this.editable && !this.suppressClick && !event.target.closest('.edge,.node')) this.$emit('create')
    },
    trace(task) { this.tracing = true; this.locate(task) },
    measure() {
      const v = this.element('viewport')
      if (v) this.frame = {x:v.scrollLeft, y:v.scrollTop, width:v.clientWidth, height:v.clientHeight}
    },
    mapRect(x,y,w,h) {
      const unitX = 100 / Math.max(this.frame.width, this.diagram.width*this.zoom+192)
      const unitY = 100 / Math.max(this.frame.height, this.diagram.height*this.zoom+144)
      return {left:x*unitX+'%', top:y*unitY+'%', width:w*unitX+'%', height:h*unitY+'%'}
    },
    wheel(event) {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const v = this.element('viewport')
      const rect = v.getBoundingClientRect()
      this.setZoom(this.zoom*Math.exp(-event.deltaY*.004), event.clientX-rect.left, event.clientY-rect.top)
    },
    shortDate(timestamp) { return Number.isFinite(timestamp) ? formatTime(timestamp).slice(5,10).replace('-', '/') : '未设截止' },
    canReceive: acceptsDependencies,
    inboundLabel(task) {
      if (task.status === 'approved') return '添加关联标记'
      if (['pending_review', 'recheck'].includes(task.status)) return '接收正式前置，需预览影响'
      return this.canReceive(task) ? '接收前置任务' : '任务已开工，前置关系已锁定'
    },
    edgePath(from, to, nodes) {
      return taskEdgePath(from.x + nodeWidth, from.y + nodeHeight / 2, to.x, to.y + nodeHeight / 2,
        nodes, { width: nodeWidth, height: nodeHeight })
    },
    select(id) {
      if (this.suppressClick) return
      this.clearConnection()
      this.chosenEdge = ''
      this.$emit('select', id)
    },
    open(id) {
      if (!this.suppressClick && !this.draggingId) this.$emit('open', id)
    },
    choose(edge) {
      this.clearConnection()
      this.chosenEdge = edge.id
      this.$emit('select', edge.target.taskId)
    },
    remove() {
      const edge = this.selectedEdge
      if (!edge || !this.editable) return
      this.graphNotice = ''
      this.$emit('disconnect', edge.fromId, edge.target.taskId, edge.reference ? 'reference' : 'dependency')
    },
    cycleEffect() {
      this.effect = this.nextEffect
      uni.setStorageSync('yx-canvas-effect', this.effect)
    },
    minimapNavigate(event) {
      const viewport = this.element('viewport')
      const board = this.element('board')
      const { currentTarget } = event
      if (!viewport || !board || !currentTarget?.getBoundingClientRect) return
      const rect = currentTarget.getBoundingClientRect()
      const x = event.detail ? (event.clientX - rect.left) / rect.width : 0.5
      const y = event.detail ? (event.clientY - rect.top) / rect.height : 0.5
      this.centerView((x * viewport.scrollWidth - board.offsetLeft) / this.zoom,
        (y * viewport.scrollHeight - board.offsetTop) / this.zoom)
    },
    element(name) { return this.$refs[name]?.$el || this.$refs[name] },
    locate(task) {
      if (!task) return
      this.select(task.taskId)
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
    setZoom(value, anchorX, anchorY) {
      const viewport = this.element('viewport')
      const board = this.element('board')
      if (this.stopDrag) return
      this.fitActive = false
      const zoom = Math.max(0.35, Math.min(2, Math.round(value * 100) / 100))
      if (!viewport?.scrollTo || !board) { this.zoom = zoom; return }
      anchorX ??= viewport.clientWidth / 2
      anchorY ??= viewport.clientHeight / 2
      const x = (viewport.scrollLeft + anchorX - board.offsetLeft) / this.zoom
      const y = (viewport.scrollTop + anchorY - board.offsetTop) / this.zoom
      this.zoom = zoom
      this.$nextTick(() => viewport.scrollTo(board.offsetLeft+x*this.zoom-anchorX, board.offsetTop+y*this.zoom-anchorY))
    },
    toggleFit() {
      if (this.canResetFit) this.setZoom(1)
      else this.fit()
    },
    fit() {
      const stage = this.element('stage')
      if (this.stopDrag) return
      if (!stage?.clientWidth || !stage.clientHeight) return
      this.fitActive = true
      this.zoom = Math.max(0.35, Math.min(1, (stage.clientWidth - 48) / this.diagram.width, (stage.clientHeight - 76) / this.diagram.height))
      this.$nextTick(() => this.centerView(this.diagram.width / 2, this.diagram.height / 2, false))
    },
    organize() {
      if (this.stopDrag || !this.tasks.length) return
      // #ifdef H5
      this.finishLayout()
      // #endif
      try {
        const positions = arrangeTaskPositions(this.tasks, {
          width: nodeWidth, height: nodeHeight, columnStep: nodeWidth + columnGap, rowStep: nodeHeight + rowGap, margin: inset
        })
        this.rememberLayout(this.positions)
        this.positions = Object.fromEntries(this.diagram.nodes.map(({ task, x, y }) => [task.taskId, { x, y }]))
        this.storeLayout(positions)
        this.clearConnection()
        // #ifdef H5
        this.animateLayout(positions, null, () => this.fit())
        // #endif
        // #ifndef H5
        this.positions = positions
        // #endif
      } catch (error) { this.graphNotice = error.message }
    },
    undoLayout() {
      if (this.stopDrag || !this.undoStack.length) return
      this.finishLayout?.()
      this.redoStack.push(this.positions)
      this.positions = this.undoStack.pop()
      this.storeLayout(Object.keys(this.positions).length ? this.positions : null)
    },
    redoLayout() {
      if (this.stopDrag || !this.redoStack.length) return
      this.finishLayout?.()
      this.undoStack.push(this.positions)
      this.positions = this.redoStack.pop()
      this.storeLayout(Object.keys(this.positions).length ? this.positions : null)
    },
    clearConnection() {
      this.portSource = ''
      this.portTarget = ''
      this.pointer = null
      this.graphNotice = ''
    },
    selectPort(id) {
      if (this.suppressClick || !this.editable) return
      this.clearConnection()
      this.portSource = id
      this.chosenEdge = ''
    },
    hoverPort(id) {
      if (this.portSource && !this.stopDrag) this.portTarget = id
    },
    finishPort(to) {
      if (this.suppressClick) return
      if (!this.portSource && this.tasks.some(task => task.taskId === to && !this.canReceive(task))) {
        this.graphNotice = '任务已开工，已保存的前置关系仍可查看。'
        return
      }
      this.submitConnection(this.portSource, to)
    },
    submitConnection(from, to) {
      if (!this.editable || !from || !to) return
      const { error, kind } = checkCanvasLink(this.tasks, from, to)
      if (error) { this.graphNotice = error; return }
      this.clearConnection()
      this.$emit('connect', from, to, kind)
    },
    restoreLayout() {
      if (!this.layoutKey) return
      try {
        const key = layoutStoragePrefix + this.layoutKey
        const saved = typeof localStorage === 'undefined' ? uni.getStorageSync(key) : localStorage.getItem(key)
        if (!saved) {
          this.positions = exampleLayout(this.tasks)
          if (Object.keys(this.positions).length) this.saveStatus = 'example'
          return
        }
        const positions = JSON.parse(saved)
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
        // An empty saved layout keeps automatic positioning for tasks with demo coordinates.
        const value = positions ? JSON.stringify(positions) : Object.keys(exampleLayout(this.tasks)).length ? '{}' : ''
        if (typeof localStorage !== 'undefined') {
          if (value) localStorage.setItem(key, value)
          else localStorage.removeItem(key)
        } else if (value) uni.setStorageSync(key, value)
        else uni.removeStorageSync(key)
        this.saveStatus = positions ? 'saved' : 'auto'
      } catch (_) {
        this.saveStatus = 'error'
      }
    },
    rememberLayout(positions) {
      this.undoStack = [...this.undoStack.slice(-29), positions]
      this.redoStack = []
    },
    // #ifdef H5
    onCanvasKey(event) {
      if (event.target.closest('input,textarea,[contenteditable]')) return
      if (event.key === 'Escape') { this.clearConnection(); this.chosenEdge = ''; return }
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z') return
      event.preventDefault()
      if (event.shiftKey) this.redoLayout()
      else this.undoLayout()
    },
    beginPan(event) {
      const viewport = event.currentTarget
      this.clearConnection()
      this.chosenEdge = ''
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
    animateLayout(target, draggedId, done) {
      this.layoutTarget = target
      if (draggedId) this.positions[draggedId] = target[draggedId]
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        this.finishLayout()
        if (done) this.$nextTick(done)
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
        if (!pending) {
          this.layoutTarget = null
          if (done) this.$nextTick(done)
        }
      }
      this.layoutFrame = requestAnimationFrame(frame)
    },
    beginDrag(event) {
      if (event.button !== 0 || !event.isPrimary || this.stopDrag) return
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
      const targetPort = (clientX, clientY) => {
        const rect = board.getBoundingClientRect()
        const x = (clientX - rect.left) / this.zoom
        const y = (clientY - rect.top) / this.zoom
        const radius = 17 / this.zoom
        let closest = null
        let minimum = radius
        for (const candidate of nodes) {
          const distance = Math.hypot(candidate.x - x, candidate.y + nodeHeight / 2 - y)
          if (distance <= minimum) { closest = candidate; minimum = distance }
        }
        return { x, y, closest }
      }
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
          if (this.portSource !== id) this.selectPort(id)
          const { x, y, closest } = targetPort(next.clientX, next.clientY)
          this.portTarget = closest?.task.taskId || ''
          this.pointer = [node.x + nodeWidth, node.y + nodeHeight / 2, closest?.x ?? x,
            closest ? closest.y + nodeHeight / 2 : y]
        } else {
          if (!this.draggingId) {
            this.draggingId = id
            this.positions = Object.fromEntries(nodes.map(({ task, x, y }) => [task.taskId, { x, y }]))
          }
          const x = Math.max(minimumPosition, node.x + dx / zoom)
          const y = Math.max(minimumPosition, node.y + dy / zoom)
          const alignX = this.snapEnabled && !next.altKey ? closestAlignment(neighbors, 'x', x, snapDistance / zoom) : null
          const alignY = this.snapEnabled && !next.altKey ? closestAlignment(neighbors, 'y', y, snapDistance / zoom) : null
          this.alignment = { x: alignX, y: alignY }
          this.animateLayout(arrangeAround(id, { x: alignX ?? x, y: alignY ?? y }, neighbors), id)
        }
      }
      const stop = () => {
        window.removeEventListener('pointermove', pointerMove)
        window.removeEventListener('pointerup', pointerUp)
        window.removeEventListener('pointercancel', pointerCancel)
        window.removeEventListener('blur', cancel)
        if (fromPort && moved) this.clearConnection()
        this.pointer = null
        this.alignment = { x: null, y: null }
        this.draggingId = ''
        this.stopDrag = null
      }
      const cancel = () => {
        stop()
        if (!fromPort && moved) {
          this.finishLayout()
          this.positions = priorPositions
        }
      }
      const pointerCancel = next => { if (next.pointerId === pointerId) cancel() }
      const pointerUp = next => {
        if (next.pointerId !== pointerId) return
        const target = fromPort && moved ? targetPort(next.clientX, next.clientY).closest : null
        stop()
        if (!moved) return
        this.suppressClick = true
        setTimeout(() => { this.suppressClick = false }, 0)
        if (!fromPort) {
          this.rememberLayout(priorPositions)
          this.storeLayout(this.layoutTarget || this.positions)
          return
        }
        if (target) this.submitConnection(id, target.task.taskId)
      }
      this.stopDrag = cancel
      window.addEventListener('pointermove', pointerMove)
      window.addEventListener('pointerup', pointerUp)
      window.addEventListener('pointercancel', pointerCancel)
      window.addEventListener('blur', cancel)
    },
    // #endif
  }
}
</script>

<style scoped>

.layout-actions{display:flex;gap:5px;align-items:center}
.layout-actions .wb-control{min-height:26px;padding:3px 7px;font-size:12px}

.graph-stage { container: graph-stage / inline-size; }
.canvas-dock {
  position: absolute;
  left: 12px;
  bottom: 13px;
  z-index: 3;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  max-width: calc(100% - 24px);
  padding: 4px;
  border: 1px solid var(--accent-border);
  border-radius: 9px;
  background: var(--paper);
  box-shadow: 0 4px 14px var(--canvas-float-shadow);
}
.canvas-dock .wb-control { padding: 3px 6px; font-size: 12px; white-space: nowrap; }
.canvas-dock .wb-control[disabled] { background: transparent; border-color: transparent; color: var(--muted); opacity: .48; cursor: not-allowed; }
.canvas-dock #fit { min-width: 77px; color: var(--ink); }
.canvas-dock .canvas-effect { min-width: 77px; }
.zoom-tools { display: flex; align-items: center; padding-inline: 3px; border-inline: 1px solid var(--line); }
.zoom-tools .zoom-step { width: 26px; padding-inline: 0; font-size: 15px; }
.zoom-tools .zoom-value { min-width: 44px; padding-inline: 2px; font-variant-numeric: tabular-nums; }
@container graph-stage (max-width: 430px) { .minimap { display: none; } }

.viewport{user-select:none}
.node-body,.port{touch-action:none}
.node-body{cursor:grab}
.graph-stage uni-button.minimap{padding:0;margin:0}
.scaled{position:relative;min-width:100%;min-height:100%}
.board{position:absolute;left:96px;top:72px;transform-origin:top left}
.alignment-guide{position:absolute;z-index:1;pointer-events:none}
.alignment-guide.vertical{top:0;bottom:0;border-left:1px dashed var(--accent)}
.alignment-guide.horizontal{left:0;right:0;border-top:1px dashed var(--accent)}

.node.located{outline:2px dashed var(--accent-line);outline-offset:5px}
.node.dragging{z-index:5}
.node.dragging .node-body{cursor:grabbing}
.tracing .node:not(.on-path,.edge-endpoint,:hover){opacity:.48}
</style>
