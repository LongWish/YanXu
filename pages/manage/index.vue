<template>
  <view class="workspace layout" :class="{'rail-collapsed': sidebarCollapsed}">
    <view class="rail" aria-label="工作台侧栏">
      <view class="sidebar-head">
        <button class="plain rail-toggle" :aria-label="sidebarCollapsed ? '展开侧栏' : '收起侧栏'" :aria-expanded="!sidebarCollapsed" title="切换侧栏" @click="sidebarCollapsed = !sidebarCollapsed">◫</button>
        <view class="wordmark"><text class="brand-mark">研</text><view>研序<text class="brand-en">项目协作</text></view></view>
      </view>
      <button class="rail-button rail-create" :disabled="busy" aria-label="新建项目" title="新建项目" @click="editProject(false)"><text class="rail-icon">＋</text><text class="rail-label">新建项目</text></button>
      <button v-if="project" class="rail-button" aria-label="查找任务" title="查找任务" @click="focusTaskSearch"><text class="rail-icon">⌕</text><text class="rail-label">查找任务</text></button>
      <view class="rail-nav" aria-label="项目导航">
        <template v-for="item in tabs" :key="item.id">
          <text v-if="item.id === 'overview' || item.id === 'recycle'" class="rail-section">{{ item.id === 'overview' ? '项目工作' : '管理记录' }}</text>
          <button class="rail-button" :class="{current: tab === item.id}" :aria-current="tab === item.id ? 'page' : undefined" :aria-label="item.title" :title="item.title" @click="tab = item.id">
            <text class="rail-icon" aria-hidden="true">{{ item.icon }}</text><text class="rail-label">{{ item.title }}</text>
            <text v-if="item.id === 'delivery' && reviews.length" class="rail-count">{{ reviews.length }}</text>
          </button>
        </template>
      </view>
      <view v-if="projects.length" class="rail-projects">
        <text class="rail-section">切换项目</text>
        <button v-for="item in projects" :key="item.projectId" class="rail-button sidebar-project" :class="{current: project?.projectId === item.projectId}" :disabled="busy" :title="item.name" @click="switchProject(item.projectId)">
          <text class="rail-icon" aria-hidden="true">·</text><text class="rail-label">{{ item.name }}</text>
        </button>
      </view>
      <view class="mast-user sidebar-foot" role="button" :aria-label="me ? '账户' : '登录'" title="点击登录 / 账户" @click="goAccount">
        <member-avatar :src="me?.avatar" :name="me?.nickname || '登'" :size="30" :role="me?.role" />
        <view class="rail-label"><text class="mast-user-name">{{ me ? me.nickname : '登录 / 账户' }}</text><text class="hint">{{ me ? roleLabels[me.role] : '点击登录' }}</text></view>
      </view>
    </view>
    <view class="main">
      <view class="workspace-header">
        <view class="breadcrumbs"><text>工作台</text><text aria-hidden="true">/</text><text>{{ tabs.find(item => item.id === tab)?.title }}</text></view>
        <view class="toolbar">
          <picker v-if="projects.length" class="project-picker mobile-project-picker" :range="projects" range-key="name" :disabled="busy" @change="pickProject"><view class="project-switch">{{ project?.name || '选择项目' }} ⌄</view></picker>
          <button class="plain" :disabled="busy" @click="tab === 'recycle' ? loadRecycle() : load()">刷新</button>
          <button v-if="owner" class="plain" :disabled="busy" @click="editProject(true)">项目设置</button>
        </view>
      </view>
        <view v-if="failure" class="error" role="alert">{{ failure }}</view>
        <view v-if="busy && !project && tab !== 'recycle'" class="panel empty">正在读取项目…</view>
        <view v-else-if="!viewerUid && tab !== 'recycle'" class="panel empty">
          <text class="heading">尚未登录</text>
          <text class="muted">请点击左下角头像登录，登录后即可管理项目。</text>
          <button class="plain primary" @click="goAccount">去登录</button>
        </view>
        <view v-else-if="!project && tab !== 'recycle'" class="panel empty">
          <text class="heading">还没有可管理的项目</text>
          <text class="muted">创建项目后，即可分配任务和编排依赖。</text>
          <button class="plain primary" @click="editProject(false)">新建项目</button>
        </view>
        <template v-if="project || tab === 'recycle'">
          <view v-if="tab === 'overview' && project" class="overview">
            <view class="project-hero">
              <view class="project-heading">
                <text class="heading">{{ project.name }}</text>
                <text class="muted">{{ project.goal }}</text>
                <button class="plain hero-link" @click="tab = 'plan'">打开工作网络 →</button>
              </view>
              <view class="project-progress" aria-label="项目进度">
                <text class="section-title">项目进度</text>
                <view class="progress-value"><text>{{ progressPercent }}%</text><text>{{ progress?.approved || 0 }} / {{ progress?.total || 0 }} 项已通过</text></view>
                <view class="progress-track" role="progressbar" aria-label="任务通过进度" :aria-valuenow="progressPercent"><view :style="{ width: progressPercent + '%' }" /></view>
                <view class="progress-meta"><text>待审核 {{ reviews.length }}</text><text>逾期 {{ progress?.overdue || 0 }}</text></view>
              </view>
            </view>
            <view class="panel attention">
              <text class="section-title">需要关注</text>
              <button v-if="reviews.length" class="rail-button attention-link" @click="tab = 'delivery'"><text class="rail-label">{{ reviews.length }} 项成果待处理</text><text>→</text></button>
              <button v-for="task in overdueTasks" :key="task.taskId" class="rail-button attention-link" @click="openTask(task.taskId)"><text class="rail-label">{{ task.title }}</text><text class="badge waiting">已逾期</text></button>
              <text v-if="!reviews.length && !overdueTasks.length" class="hint">暂无待审核或逾期任务。</text>
            </view>
          </view>
          <view v-else-if="tab === 'plan'" class="plan" :class="{'details-expanded': taskPaneOpen}">
            <plan-graph ref="workGraph" :key="layoutKey || project.projectId" :layout-key="layoutKey" :tasks="tasks" :names="names" :avatars="avatars" :selected-id="selectedId" :editable="!busy"
              @select="inspectTask" @open="openTask" @connect="connect" @disconnect="disconnect">
              <template #actions>
                <button class="plain" :aria-expanded="taskPaneOpen" @click="taskPaneOpen = !taskPaneOpen">任务面板</button>
                <button class="plain primary" :disabled="busy" @click="editTask(null)">＋ 新建任务</button>
              </template>
            </plan-graph>
            <view v-if="taskPaneOpen" class="task-pane" aria-label="任务面板">
              <view class="pane-toolbar">
                <button class="plain" :aria-pressed="taskPaneView === 'list'" @click="taskPaneView = 'list'">任务索引</button>
                <button class="plain" :aria-pressed="taskPaneView === 'detail'" @click="taskPaneView = 'detail'">当前任务</button>
                <button class="plain pane-locate" :disabled="!selected" @click="$refs.workGraph?.locate(selected)">定位</button>
              </view>
              <view v-if="taskPaneView === 'list'" class="task-list">
                <view class="list-tools">
                  <input v-model="taskQuery" class="input" placeholder="搜索任务、执行人" aria-label="搜索任务、执行人" />
                  <picker :range="taskFilters" range-key="label" :value="taskFilterIndex" @change="taskFilterIndex = Number($event.detail.value)"><view class="plain filter-control">{{ taskFilters[taskFilterIndex].label }} ⌄</view></picker>
                </view>
              <text v-if="!visibleTasks.length" class="hint">{{ tasks.length ? '没有匹配的任务。' : '任务发布前可先保存草稿。' }}</text>
              <button v-for="item in visibleTasks" :key="item.taskId" class="task-row" :class="[item.status, {active: item.taskId === selectedId}]" @click="inspectTask(item.taskId)">
                <member-avatar :src="avatars[item.assigneeUid]" :name="names[item.assigneeUid]" :size="24" :role="roles[item.assigneeUid]" />
                <view class="task-row-copy">
                  <text class="task-name">{{ item.title }}</text>
                  <text class="hint">{{ names[item.assigneeUid] || '待分配' }}</text>
                </view>
                <text class="badge" :class="item.status">{{ statusLabels[item.status] || item.status }}</text>
              </button>
            </view>
            <view v-else class="inspector">
              <template v-if="selected">
                <view class="between"><text class="section-title">{{ selected.title }}</text><text class="badge">{{ statusLabels[selected.status] || selected.status }}</text></view>
                <view class="facts">
                  <text>执行人</text>
                  <view class="fact-person"><member-avatar :src="avatars[selected.assigneeUid]" :name="names[selected.assigneeUid]" :size="20" :role="roles[selected.assigneeUid]" /><text>{{ names[selected.assigneeUid] || '待分配' }}</text></view>
                  <text>计划开始</text><text>{{ selected.plannedStartAt ? formatTime(selected.plannedStartAt) : '前置通过后' }}</text>
                  <text>截止时间</text><text>{{ selected.dueAt ? formatTime(selected.dueAt) : '未设置' }}</text>
                  <text>审核人</text>
                  <view class="fact-reviewers">
                    <avatar-stack v-if="reviewerMembers(selected).length" :members="reviewerMembers(selected)" :max="4" :size="20" />
                    <text>{{ reviewerText(selected) }}</text>
                  </view>
                </view>
                <view class="subsection"><text class="section-title">交付物与验收</text><text class="muted">{{ selected.deliverable || '未设置交付物' }}</text><text class="muted">{{ selected.acceptanceCriteria || '未设置验收要求' }}</text></view>
                <view class="subsection">
                  <text class="section-title">前置任务</text>
                  <button v-for="id in selected.prerequisiteIds" :key="id" class="task-row" @click="selectedId = id">{{ taskNames[id] || '前置任务' }}</button>
                  <text v-if="!selected.prerequisiteIds?.length" class="hint">无前置任务</text>
                  <text v-else-if="selected.blockingTaskIds?.length" class="hint">等待通过 · {{ selected.blockingTaskIds.map(id => taskNames[id] || id).join('、') }}</text>
                </view>
                <view class="subsection">
                  <text class="section-title">后续任务</text>
                  <button v-for="item in following" :key="item.taskId" class="task-row" @click="selectedId = item.taskId">{{ item.title }}</button>
                  <text v-if="!following.length" class="hint">无后续任务</text>
                </view>
                <view class="toolbar task-actions">
                  <button class="plain" :disabled="busy" @click="openTask(selected.taskId)">任务详情</button>
                  <button class="plain" :disabled="busy" @click="editTask(selected)">{{ selected.status === 'approved' ? '推进方式' : '编辑任务' }}</button>
                  <button v-if="selected.status === 'draft'" class="plain primary" :disabled="busy" @click="publish(selected)">发布任务</button>
                  <button v-else class="plain primary" @click="tab = 'delivery'">成果与审核</button>
                  <button v-if="selected.status === 'approved'" class="plain" :disabled="busy" @click="openRisk(selected, 'revoke_acceptance')">撤回验收</button>
                  <button v-if="reviewStates.includes(selected.status)" class="plain" :disabled="busy" @click="openRisk(selected, 'update_review_basis')">调整验收依据</button>
                  <button v-if="selected.status !== 'draft'" class="plain" :disabled="busy" @click="removeTask">删除任务</button>
                  <button v-if="['waiting', 'scheduled', 'ready'].includes(selected.status)" class="plain" :disabled="busy" @click="withdrawPublication">撤回派发</button>
                </view>
              </template>
              <text v-else class="hint">选中任务查看计划和前置依赖。</text>
            </view>
            </view>
          </view>

          <view v-else-if="tab === 'delivery'" class="panel">
            <view class="between"><text class="section-title">成果与审核</text><text class="hint">待处理 {{ reviews.length }}</text></view>
            <view v-for="item in reviews" :key="item.taskId" class="record">
              <view class="between"><text class="task-name">{{ item.title }} · 第 {{ item.submission.versionNo }} 版</text><text class="badge" :class="item.status">{{ statusLabels[item.status] }}</text></view>
              <text class="muted">{{ item.submission.summary }}</text>
              <view class="fact-person">
                <member-avatar :src="avatars[item.submission.submittedBy]" :name="names[item.submission.submittedBy]" :size="20" :role="roles[item.submission.submittedBy]" />
                <text class="hint">{{ names[item.submission.submittedBy] || '项目成员' }} · {{ formatTime(item.submission.submittedAt) }}</text>
              </view>
              <view class="toolbar"><button class="plain" @click="openTask(item.taskId, item.submission.submissionId)">{{ item.canReview ? '打开版本并审核' : '查看版本' }}</button></view>
            </view>
            <text v-if="!reviews.length" class="hint">暂无待审核或待复核的成果。</text>
            <view v-if="selected && selected.status !== 'draft'" class="subsection"><button class="plain" @click="openTask(selected.taskId)">查看 {{ selected.title }} 的成果历史</button></view>
          </view>

          <view v-else-if="tab === 'members'" class="panel">
            <view class="between"><text class="section-title">项目成员</text><button v-if="owner && !personalProject" class="plain" :disabled="busy" @click="newInvite">生成邀请码</button></view>
            <view v-if="invite" class="record between"><text selectable>{{ invite.code }} · 有效至 {{ formatTime(invite.expiresAt) }}</text><button class="plain" @click="copyInvite">复制</button></view>
            <view v-for="member in members" :key="member.uid" class="record between member-record">
              <view class="member-id">
                <member-avatar :src="member.avatar" :name="member.nickname" :size="34" :role="member.role" />
                <view class="member-copy">
                  <view class="row"><text class="task-name">{{ member.nickname }}</text><text class="badge role" :class="member.role">{{ roleLabels[member.role] }}</text></view>
                  <text class="hint">已通过 {{ memberCount(member.uid, 'approved') }} · 加入于 {{ formatTime(member.joinedAt) }}</text>
                </view>
              </view>
              <view v-if="owner && !personalProject && member.role !== 'owner'" class="toolbar">
                <button class="plain" :disabled="busy" @click="callMember('setMemberRole', member, { role: member.role === 'admin' ? 'member' : 'admin' })">{{ member.role === 'admin' ? '撤销管理员' : '设为管理员' }}</button>
                <button class="plain" :disabled="busy" @click="confirmMember('transferProjectOwner', member, '转让组长')">转让组长</button>
                <button class="plain" :disabled="busy" @click="confirmMember('removeProjectMember', member, '移出项目')">移出项目</button>
              </view>
            </view>
            <view v-for="member in formerMembers" :key="member.uid" class="record between">
              <view class="fact-person"><member-avatar :src="member.avatar" :name="member.nickname" :size="24" :role="member.role" /><text>{{ member.nickname || '历史成员' }} · {{ member.status === 'removed' ? '已移出' : '已离组' }}</text></view>
              <button v-if="owner && member.status === 'removed'" class="plain" :disabled="busy" @click="callMember('allowMemberRejoin', member)">允许重新加入</button>
            </view>
          </view>

          <view v-else class="panel">
            <view class="between"><text class="section-title">回收站</text><button class="plain" :disabled="busy" @click="loadRecycle">刷新</button></view>
            <text class="label">已删除的项目</text>
            <view v-for="item in deletedProjects" :key="item.projectId" class="record between">
              <view><text class="task-name">{{ item.name }}</text><text class="hint">删除于 {{ formatTime(item.deletedAt) }} · 恢复期至 {{ formatTime(item.restoreUntil) }}</text></view>
              <view class="toolbar">
                <button v-if="!item.purgeJobId" class="plain" :disabled="busy" @click="restoreProject(item)">恢复</button>
                <button v-else class="plain" :disabled="busy" @click="readDeletionJob(item.purgeJobId)">清理进度</button>
                <button v-if="!item.purgeJobId && purgeDue(item)" class="plain" :disabled="busy" @click="confirmPurge('project', item)">永久删除</button>
              </view>
            </view>
            <text v-if="!deletedProjects.length" class="hint">没有已删除的项目。</text>
            <text class="label">已删除的任务</text>
            <view v-for="item in deletedTasks" :key="item.taskId" class="record between">
              <view><text class="task-name">{{ item.title }}</text><text class="hint">删除于 {{ formatTime(item.deletedAt) }} · 原状态 {{ statusLabels[item.status] || item.status }}</text></view>
              <view class="toolbar">
                <button v-if="!item.purgeJobId" class="plain" :disabled="busy" @click="restoreTask(item)">恢复</button>
                <button v-else class="plain" :disabled="busy" @click="readDeletionJob(item.purgeJobId)">清理进度</button>
                <button v-if="owner && !item.purgeJobId && purgeDue(item)" class="plain" :disabled="busy" @click="confirmPurge('task', item)">永久删除</button>
              </view>
            </view>
            <text v-if="!deletedTasks.length" class="hint">没有已删除的任务。</text>
            <text v-if="purgeJob" class="hint">{{ purgeJob.status === 'completed' ? '永久删除完成' : '云端清理中' }}</text>
          </view>
        </template>
    </view>

    <view v-if="dialog" class="scrim" @click.self="close">
      <view class="dialog" role="dialog" aria-modal="true" :aria-label="dialog.title">
        <view class="between"><text class="section-title">{{ dialog.title }}</text><button class="plain" :disabled="busy" @click="close">关闭</button></view>
        <view v-if="failure" class="error" role="alert">{{ failure }}</view>
        <template v-if="dialog.kind === 'project'">
          <text class="label">项目名称</text><input class="input" v-model="dialog.name" maxlength="100" />
          <text class="label">项目目标</text><textarea class="input" v-model="dialog.goal" maxlength="4000" />
          <text class="label">项目截止时间（选填，北京时间）</text>
          <input class="input" type="text" v-model="dialog.dueAt" placeholder="YYYY-MM-DD HH:mm" />
          <text class="label">工作流预设</text>
          <picker :range="availableWorkflows" range-key="title" :value="workflowIndex" :disabled="availableWorkflows.length === 1" @change="selectProjectWorkflow">
            <view class="input">{{ availableWorkflows[workflowIndex].title }}</view>
          </picker>
          <workflow-options v-model="dialog.workflow" project-level :personal="dialog.workflow.preset === 'personal'" :disabled="busy" />
          <text v-if="dialog.id" class="hint">这里设置新任务的默认开工和审核方式。已有任务可单独调整。</text>
          <template v-if="dialog.id">
            <text class="label">复核策略</text>
            <picker :range="policies" range-key="title" :value="policyIndex" @change="dialog.policy = policies[$event.detail.value].id"><view class="input">{{ policies[policyIndex].title }}</view></picker>
          </template>
          <view class="toolbar dialog-actions"><button v-if="dialog.id && owner" class="plain" :disabled="busy" @click="deleteProject">删除项目</button><button class="plain primary" :disabled="busy" @click="saveProject">保存项目</button></view>
        </template>
        <template v-else-if="dialog.kind === 'task'">
          <text class="label">任务标题</text><input class="input" v-model="dialog.name" maxlength="200" :disabled="Boolean(dialog.id && dialog.status !== 'draft')" />
          <template v-if="dialog.plan">
            <view class="split">
              <view><text class="label">计划开始</text><input class="input" v-model="dialog.plannedStartAt" placeholder="YYYY-MM-DD HH:mm" /></view>
              <view><text class="label">截止时间</text><input class="input" v-model="dialog.dueAt" placeholder="YYYY-MM-DD HH:mm" /></view>
            </view>
            <text class="label">执行人</text>
            <picker :range="memberChoices" range-key="nickname" @change="pickAssignee"><view class="input">{{ names[dialog.assigneeUid] || '暂未分配' }}</view></picker>
            <text class="label">交付物</text><textarea class="input" v-model="dialog.deliverable" maxlength="4000" />
            <text class="label">验收要求</text><textarea class="input" v-model="dialog.acceptanceCriteria" maxlength="4000" />
            <text class="label">前置任务</text>
            <checkbox-group @change="dialog.prerequisiteIds = $event.detail.value">
              <label v-for="item in taskOptions" :key="item.taskId" class="check"><checkbox :value="item.taskId" :checked="dialog.prerequisiteIds.includes(item.taskId)" />{{ item.title }}</label>
            </checkbox-group>
          </template>
          <template v-else-if="dialog.canExtend"><text class="label">延期截止时间</text><input class="input" v-model="dialog.dueAt" placeholder="YYYY-MM-DD HH:mm" /></template>
          <workflow-options v-model="dialog.modes" :personal="personalProject" :disabled="busy" />
          <template v-if="dialog.status !== 'approved' && dialog.modes.reviewMode === 'manual'">
          <text class="label">指定审核人（可多选，留空使用默认审核）</text>
          <checkbox-group @change="dialog.reviewerUids = $event.detail.value">
            <label v-for="member in reviewerChoices" :key="member.uid" class="check"><checkbox :value="member.uid" :checked="dialog.reviewerUids.includes(member.uid)" />{{ member.nickname }}</label>
          </checkbox-group>
          </template>
          <template v-if="dialog.plan || dialog.canExtend">
          <text class="label">交付材料</text>
          <label class="check"><switch :checked="dialog.requireDeliveryMaterials" @change="dialog.requireDeliveryMaterials = $event.detail.value" />必须附交付材料（文件或链接）</label>
          </template>
          <view class="toolbar dialog-actions">
            <button v-if="!dialog.id" class="plain" :disabled="busy" @click="saveTask(true)">保存草稿</button>
            <button class="plain primary" :disabled="busy" @click="saveTask(false)">{{ dialog.id ? '保存任务' : '创建并发布' }}</button>
            <button v-if="owner && dialog.canExtend" class="plain" :disabled="busy" @click="openHandoff(dialog.id)">交接执行人</button>
          </view>
        </template>
        <template v-else-if="dialog.kind === 'risk'">
          <template v-if="dialog.action === 'update_review_basis' && !dialog.graphOnly">
            <text class="label">交付物</text><textarea class="input" v-model="dialog.deliverable" maxlength="4000" @input="dialog.preview = null" />
            <text class="label">验收要求</text><textarea class="input" v-model="dialog.acceptanceCriteria" maxlength="4000" @input="dialog.preview = null" />
            <text class="label">前置任务</text>
            <checkbox-group @change="updateRiskDependencies">
              <label v-for="item in taskOptions" :key="item.taskId" class="check"><checkbox :value="item.taskId" :checked="dialog.prerequisiteIds.includes(item.taskId)" />{{ item.title }}</label>
            </checkbox-group>
          </template>
          <text v-if="dialog.graphOnly" class="hint">{{ dialog.graphSummary }}</text>
          <text class="label">变更原因</text><textarea class="input" v-model="dialog.reason" maxlength="4000" @input="dialog.preview = null" />
          <view v-if="dialog.preview" class="record">
            <text class="section-title">影响范围</text>
            <text v-for="item in dialog.preview.impacts" :key="item.taskId" class="muted">{{ item.title }} · {{ statusLabels[item.fromStatus] || item.fromStatus }} → {{ statusLabels[item.toStatus] || item.toStatus }}</text>
            <text v-if="!dialog.preview.impacts.length" class="hint">没有受影响的成果状态。</text>
            <text v-if="!dialog.preview.canConfirm" class="hint">此变更须由项目组长确认。</text>
          </view>
          <view class="toolbar dialog-actions">
            <button class="plain" :disabled="busy" @click="previewRisk">预览影响</button>
            <button v-if="dialog.preview?.canConfirm" class="plain primary" :disabled="busy" @click="confirmRisk">确认变更</button>
          </view>
        </template>
        <template v-else-if="dialog.kind === 'handoff'">
          <text class="label">接手成员</text>
          <picker :range="handoffChoices" range-key="nickname" @change="dialog.assigneeUid = handoffChoices[$event.detail.value].uid"><view class="input">{{ names[dialog.assigneeUid] || '请选择' }}</view></picker>
          <view class="toolbar dialog-actions"><button class="plain primary" :disabled="busy || !dialog.assigneeUid" @click="saveHandoff">确认交接</button></view>
        </template>
      </view>
    </view>
  </view>
</template>

<script>
import WorkflowOptions from '@/components/workflow-options/workflow-options.vue'
import PlanGraph from '@/components/plan-graph/plan-graph.vue'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import AvatarStack from '@/components/member-avatar/avatar-stack.vue'
import { callProject, listAll, requestId, statusLabels, roleLabels, formatTime, taskUrl, memberDirectory, workflowPresets, workflowSettings } from '@/services/project.js'
import { formatDependencyError } from '@/services/task-network.mjs'

const editablePlan = ['draft', 'waiting', 'ready', 'scheduled']
const reviewStates = ['pending_review', 'recheck', 'approved']

function fieldTime(text, previous) {
  if (!text.trim()) return null
  const normalized = text.trim().replace('T', ' ')
  if (previous != null && normalized === formatTime(previous)) return previous
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(normalized)) throw new Error('时间请填写为 YYYY-MM-DD HH:mm')
  const value = Date.parse(normalized.replace(' ', 'T') + ':00+08:00')
  if (!Number.isFinite(value) || formatTime(value) !== normalized) throw new Error('请选择有效的北京时间')
  return value
}

function valuesBy(items, key, value) {
  return Object.fromEntries(items.map(item => [item[key], item[value]]))
}

export default {
  components: { PlanGraph, MemberAvatar, AvatarStack, WorkflowOptions },
  data() {
    return {
      tabs: [{ id: 'overview', title: '项目概览', icon: '⌂' }, { id: 'plan', title: '工作网络', icon: '◇' }, { id: 'delivery', title: '成果与审核', icon: '⇧' }, { id: 'members', title: '项目成员', icon: '≡' }, { id: 'recycle', title: '回收站', icon: '↺' }],
      policies: [{ id: 'preserve', title: '一级 · 保留原通过结果' }, { id: 'automatic', title: '二级 · 受影响成果进入复核' }, { id: 'owner_confirmation', title: '三级 · 组长确认后进入复核' }],
      projects: [], project: null, tasks: [], reviews: [], members: [], formerMembers: [], progress: null, invite: null,
      deletedProjects: [], deletedTasks: [], purgeJob: null,
      sidebarCollapsed: false, taskPaneOpen: false, taskPaneView: 'detail', taskQuery: '', taskFilterIndex: 0,
      taskFilters: [
        { label: '全部状态', states: [] }, { label: '待审核 / 复核', states: ['pending_review', 'recheck'] },
        { label: '等待前置', states: ['waiting'] }, { label: '处理中', states: ['ready', 'in_progress', 'changes_requested'] },
        { label: '已通过', states: ['approved'] }, { label: '草稿', states: ['draft'] }
      ],
      tab: 'overview', selectedId: '', viewerUid: '', dialog: null, busy: false, failure: '', statusLabels, roleLabels, reviewStates, workflowPresets
    }
  },
  computed: {
    layoutKey() {
      return this.viewerUid && this.project ? JSON.stringify([this.viewerUid, this.project.projectId]) : ''
    },
    progressPercent() {
      return this.progress?.total ? Math.round(this.progress.approved / this.progress.total * 100) : 0
    },
    overdueTasks() { return this.tasks.filter(task => task.overdue) },
    visibleTasks() {
      const query = this.taskQuery.trim().toLocaleLowerCase()
      const states = this.taskFilters[this.taskFilterIndex].states
      return this.tasks.filter(task => (!states.length || states.includes(task.status)) &&
        (!query || [task.title, this.names[task.assigneeUid] || '待分配'].some(value => value.toLocaleLowerCase().includes(query))))
    },
    owner() { return this.project?.role === 'owner' },
    names() { return valuesBy([...this.formerMembers, ...this.members], 'uid', 'nickname') },
    directory() { return memberDirectory([...this.formerMembers, ...this.members]) },
    avatars() { return this.directory.avatars },
    roles() { return Object.fromEntries([...this.formerMembers, ...this.members].map(member => [member.uid, member.role])) },
    me() { return this.members.find(member => member.uid === this.viewerUid) },
    taskNames() { return valuesBy(this.tasks, 'taskId', 'title') },
    selected() { return this.tasks.find(task => task.taskId === this.selectedId) },
    following() { return this.tasks.filter(task => task.prerequisiteIds?.includes(this.selectedId)) },
    taskOptions() { return this.tasks.filter(task => task.taskId !== this.dialog?.id) },
    memberChoices() { return [{ uid: '', nickname: '暂未分配' }, ...this.members] },
    reviewerChoices() { return this.members.filter(member => member.uid !== this.dialog?.assigneeUid && ['owner', 'admin'].includes(member.role)) },
    handoffChoices() { return this.members.filter(member => member.uid !== this.selected?.assigneeUid) },
    policyIndex() { return Math.max(0, this.policies.findIndex(item => item.id === this.dialog?.policy)) },
    personalProject() { return this.project?.workflow?.preset === 'personal' },
    availableWorkflows() {
      return this.dialog?.id ? workflowPresets.filter(item => (item.id === 'personal') === this.personalProject) : workflowPresets
    },
    workflowIndex() { return Math.max(0, this.availableWorkflows.findIndex(item => item.id === this.dialog?.workflow?.preset)) }
  },
  watch: {
    tab(value) { if (value === 'recycle') this.loadRecycle() }
  },
  onShow() {
    this.viewerUid = uniCloud.getCurrentUserInfo().uid || ''
    this.load()
  },
  onPullDownRefresh() { this.load().finally(() => uni.stopPullDownRefresh()) },
  methods: {
    formatTime,
    inspectTask(id) {
      this.selectedId = id
      this.taskPaneView = 'detail'
      this.taskPaneOpen = true
    },
    focusTaskSearch() {
      this.tab = 'plan'
      this.$nextTick(() => this.$refs.workGraph?.focusSearch())
    },
    openTask(id, version) { uni.navigateTo({ url: taskUrl(id, version) }) },
    memberCount(uid, status) { return this.progress?.byAssignee?.find(item => item.uid === uid)?.counts?.[status] || 0 },
    reviewerText(task) { return (task.reviewerUids || (task.reviewerUid ? [task.reviewerUid] : [])).map(id => this.names[id] || '项目成员').join('、') || '组长或管理员，提交人回避' },
    reviewerMembers(task) {
      return (task.reviewerUids || (task.reviewerUid ? [task.reviewerUid] : [])).map(uid => ({
        uid, nickname: this.names[uid] || '项目成员', avatar: this.avatars[uid], role: this.roles[uid]
      }))
    },
    async run(work) {
      if (this.busy) return
      this.busy = true
      this.failure = ''
      try { await work() } catch (error) {
        const conflicts = error.data?.tasks?.map(task => task.title).join('、')
        this.failure = conflicts ? error.message + '：' + conflicts : formatDependencyError(error, this.taskNames)
      } finally { this.busy = false }
    },
    async readProjects() { this.projects = await listAll('listMyProjects', { managedOnly: true }) },
    load() {
      if (!this.viewerUid) { this.project = null; this.selectedId = ''; this.failure = ''; return Promise.resolve() }
      return this.run(async () => {
        await this.readProjects()
        const next = this.projects.find(item => item.projectId === this.project?.projectId) || this.projects[0]
        if (next) await this.readProject(next.projectId)
        else { this.project = null; this.selectedId = '' }
      })
    },
    goAccount() { uni.navigateTo({ url: '/pages/account/index' }) },
    pickProject(event) {
      const target = this.projects[Number(event.detail.value)]
      if (target) return this.switchProject(target.projectId)
    },
    switchProject(projectId) {
      return this.run(async () => {
        this.dialog = null
        await this.readProject(projectId)
        this.tab = 'overview'
        this.taskPaneOpen = false
        this.taskQuery = ''
        this.taskFilterIndex = 0
      })
    },
    async readProject(projectId) {
      const project = await callProject('getProject', { projectId })
      if (!['owner', 'admin'].includes(project.role)) {
        this.project = null
        throw new Error('你当前没有这个项目的管理权限')
      }
      const changed = this.project?.projectId !== projectId
      if (changed) this.invite = null
      const query = { projectId }
      const [members, tasks, reviews, progress] = await Promise.all([
        listAll('listMembers', query), listAll('listProjectTasks', { ...query, includeDrafts: true }),
        listAll('listPendingReviews', query), callProject('getProjectProgress', query)
      ])
      Object.assign(this, { project, members, tasks, reviews, progress, formerMembers: [] })
      this.selectedId = tasks.some(task => task.taskId === this.selectedId) ? this.selectedId : tasks[0]?.taskId || ''
      if (project.role === 'owner') {
        try { this.formerMembers = (await listAll('listMemberHistory', query)).filter(item => item.status !== 'active') }
        catch (error) { this.failure = '成员历史：' + error.message }
      }
    },
    selectProjectWorkflow(event) {
      const preset = this.availableWorkflows[Number(event.detail.value)]?.id
      if (preset) this.dialog.workflow = workflowSettings({ preset })
    },
    editProject(editing) {
      this.failure = ''
      const item = editing ? this.project : null
      this.dialog = { kind: 'project', title: item ? '项目设置' : '新建项目', id: item?.projectId,
        name: item?.name || '', goal: item?.goal || '', dueAt: item?.dueAt ? formatTime(item.dueAt) : '',
        policy: item?.recheckPolicy || 'preserve', workflow: workflowSettings(item?.workflow), requestId: requestId() }
      if (!editing) {
        const dialog = this.dialog
        const initial = dialog.workflow
        callProject('getWorkflowPreferences').then(({ workflow }) => {
          if (this.dialog === dialog && dialog.workflow === initial) dialog.workflow = workflowSettings(workflow)
        }).catch(() => {})
      }
    },
    close() { if (!this.busy) { this.dialog = null; this.failure = '' } },
    saveProject() {
      return this.run(async () => {
        const dialog = this.dialog
        const fields = { name: dialog.name.trim(), goal: dialog.goal.trim(), dueAt: fieldTime(dialog.dueAt, dialog.id ? this.project.dueAt : null) }
        if (!fields.name || !fields.goal) throw new Error('请填写项目名称与目标')
        let saved
        if (dialog.id) {
          saved = await callProject('updateProject', { ...fields, projectId: dialog.id })
          if ((saved.recheckPolicy || 'preserve') !== dialog.policy) {
            await callProject('setRecheckPolicy', { projectId: dialog.id, recheckPolicy: dialog.policy })
          }
          if (JSON.stringify(workflowSettings(saved.workflow)) !== JSON.stringify(dialog.workflow)) {
            await this.saveWorkflow(dialog.id, dialog.workflow)
          }
        } else {
          const fingerprint = JSON.stringify({ ...fields, workflow: dialog.workflow })
          if (dialog.lastPayload && dialog.lastPayload !== fingerprint) dialog.requestId = requestId()
          dialog.lastPayload = fingerprint
          saved = await callProject('createProject', { ...fields, requestId: dialog.requestId, workflow: dialog.workflow })
        }
        this.dialog = null
        await this.readProjects()
        await this.readProject(saved.projectId)
      })
    },
    async saveWorkflow(projectId, workflow) {
      const preview = await callProject('previewProjectWorkflow', { projectId, workflow })
      await callProject('setProjectWorkflow', { projectId, workflow, revision: preview.revision, confirmation: preview.confirmation })
    },
    editTask(task) {
      this.failure = ''
      this.dialog = {
        kind: 'task', title: task ? '编辑任务' : '新建任务', id: task?.taskId, name: task?.title || '',
        status: task?.status, version: task?.version, plan: !task || editablePlan.includes(task.status), canExtend: ['in_progress', 'changes_requested'].includes(task?.status),
        dueAt: task?.dueAt ? formatTime(task.dueAt) : '',
        plannedStartAt: task?.plannedStartAt ? formatTime(task.plannedStartAt) : '',
        assigneeUid: task?.assigneeUid || (this.personalProject ? this.viewerUid : ''),
        modes: {
          startMode: task?.startMode ?? workflowSettings(this.project?.workflow).startMode,
          reviewMode: task?.reviewMode ?? workflowSettings(this.project?.workflow).reviewMode
        },
        deliverable: task?.deliverable || '', acceptanceCriteria: task?.acceptanceCriteria || '',
        prerequisiteIds: [...(task?.prerequisiteIds || [])], reviewerUids: [...(task?.reviewerUids || (task?.reviewerUid ? [task.reviewerUid] : []))],
        requireDeliveryMaterials: task?.requireDeliveryMaterials !== false,
        requestId: requestId()
      }
    },
    pickAssignee(event) {
      this.dialog.assigneeUid = this.memberChoices[Number(event.detail.value)].uid
      this.dialog.reviewerUids = this.dialog.reviewerUids.filter(uid => uid !== this.dialog.assigneeUid)
    },
    saveTask(draft) {
      return this.run(async () => {
        const d = this.dialog
        const previous = this.tasks.find(task => task.taskId === d.id)
        const fields = { ...d.modes }
        if (d.status !== 'approved' && d.modes.reviewMode === 'manual') fields.reviewerUids = d.reviewerUids
        const stillDraft = draft || d.status === 'draft'
        if (d.plan) {
          const plan = {
            assigneeUid: d.assigneeUid || null, dueAt: fieldTime(d.dueAt, previous?.dueAt),
            plannedStartAt: fieldTime(d.plannedStartAt, previous?.plannedStartAt),
            deliverable: d.deliverable.trim(), acceptanceCriteria: d.acceptanceCriteria.trim(), prerequisiteIds: d.prerequisiteIds,
            requireDeliveryMaterials: d.requireDeliveryMaterials
          }
          if (!stillDraft && (!plan.assigneeUid || !plan.dueAt || !plan.deliverable || !plan.acceptanceCriteria)) {
            throw new Error('发布任务需要执行人、截止时间、交付物和验收要求')
          }
          Object.assign(fields, plan)
        } else if (d.canExtend) {
          fields.dueAt = fieldTime(d.dueAt, previous?.dueAt)
          fields.requireDeliveryMaterials = d.requireDeliveryMaterials
        }
        if (!d.id || d.status === 'draft') {
          fields.title = d.name.trim()
          if (!fields.title) throw new Error('请填写任务标题')
        }
        let task
        if (d.id) {
          task = await callProject('updateTaskPlan', { taskId: d.id, version: d.version, changes: fields })
        } else {
          const signature = JSON.stringify({ draft, ...fields })
          if (d.lastPayload && d.lastPayload !== signature) d.requestId = requestId()
          d.lastPayload = signature
          task = await callProject('createTask', { projectId: this.project.projectId, requestId: d.requestId, draft, ...fields })
        }
        this.selectedId = task.taskId
        this.dialog = null
        await this.readProject(this.project.projectId)
      })
    },
    publish(task) {
      this.confirmDialog('发布任务', task.title, () => this.run(async () => {
        await callProject('publishTask', { taskId: task.taskId, version: task.version })
        await this.readProject(this.project.projectId)
      }))
    },
    connect(from, to) { this.changeDependencies(from, to, true) },
    disconnect(from, to) { this.changeDependencies(from, to, false) },
    changeDependencies(from, to, adding) {
      if (this.busy) return
      this.failure = ''
      const item = this.tasks.find(task => task.taskId === to)
      if (!item || from === to) { this.failure = '任务不能依赖自身'; return }
      const old = item.prerequisiteIds || []
      if (adding && old.includes(from)) { this.failure = '这条依赖已经存在'; return }
      const prerequisiteIds = adding ? [...old, from] : old.filter(id => id !== from)
      if (reviewStates.includes(item.status)) {
        this.openRisk(item, 'update_review_basis', prerequisiteIds)
        return
      }
      return this.run(async () => {
        await callProject('updateTaskPlan', { taskId: to, version: item.version, changes: { prerequisiteIds } })
        await this.readProject(this.project.projectId)
      })
    },
    openRisk(task, action, dependencies) {
      this.failure = ''
      const existing = [...(task.prerequisiteIds || [])]
      this.dialog = { kind: 'risk', title: action === 'revoke_acceptance' ? '撤回验收' : '调整验收依据', id: task.taskId,
        action, reason: '', deliverable: task.deliverable, acceptanceCriteria: task.acceptanceCriteria,
        prerequisiteIds: dependencies ?? existing, graphOnly: Boolean(dependencies),
        graphSummary: '保存后的前置任务：' + ((dependencies || []).map(id => this.taskNames[id] || id).join('、') || '无'), preview: null }
    },
    updateRiskDependencies(event) { this.dialog.prerequisiteIds = event.detail.value; this.dialog.preview = null },
    riskPayload() {
      const d = this.dialog
      const reason = d.reason.trim()
      if (!reason) throw new Error('请填写变更原因')
      const payload = { taskId: d.id, action: d.action, reason }
      if (d.action === 'update_review_basis') payload.changes = d.graphOnly ? { prerequisiteIds: d.prerequisiteIds }
        : { deliverable: d.deliverable.trim(), acceptanceCriteria: d.acceptanceCriteria.trim(), prerequisiteIds: d.prerequisiteIds }
      return payload
    },
    previewRisk() {
      return this.run(async () => {
        this.dialog.preview = null
        this.dialog.preview = await callProject('previewReviewChange', this.riskPayload())
      })
    },
    confirmRisk() {
      return this.run(async () => {
        const { revision, confirmation } = this.dialog.preview
        try { await callProject('confirmReviewChange', { ...this.riskPayload(), revision, confirmation }) }
        catch (error) { this.dialog.preview = null; throw error }
        this.dialog = null
        await this.readProject(this.project.projectId)
      })
    },
    confirmDialog(title, content, apply) {
      uni.showModal({ title, content, success: ({ confirm }) => { if (confirm) apply() } })
    },
    newInvite() {
      this.confirmDialog('生成邀请码', '当前邀请码将失效。', () => this.run(async () => {
        this.invite = await callProject('rotateInvite', { projectId: this.project.projectId })
      }))
    },
    copyInvite() { uni.setClipboardData({ data: this.invite.code }) },
    callMember(method, member, data = {}) {
      return this.run(async () => {
        const projectId = this.project.projectId
        await callProject(method, { projectId, uid: member.uid, ...data })
        await this.readProjects()
        if (this.projects.some(item => item.projectId === projectId)) await this.readProject(projectId)
        else if (this.projects.length) await this.readProject(this.projects[0].projectId)
        else { this.project = null; this.selectedId = '' }
      })
    },
    confirmMember(method, member, title) {
      this.confirmDialog(title, title + ' · ' + member.nickname, () => this.callMember(method, member))
    },
    openHandoff(id) {
      const task = this.tasks.find(item => item.taskId === id)
      this.dialog = { kind: 'handoff', title: '交接执行人', id, version: task.version, assigneeUid: '' }
    },
    saveHandoff() {
      return this.run(async () => {
        const { id, version, assigneeUid } = this.dialog
        await callProject('handoffTask', { taskId: id, version, assigneeUid })
        this.dialog = null
        await this.readProject(this.project.projectId)
      })
    },
    loadRecycle() { return this.run(() => this.readRecycle()) },
    async readRecycle() {
      const [projects, tasks] = await Promise.all([
        listAll('listDeletedProjects'),
        this.project ? listAll('listDeletedTasks', { projectId: this.project.projectId }) : Promise.resolve([])
      ])
      this.deletedProjects = projects
      this.deletedTasks = tasks
    },
    readDeletionJob(jobId) {
      return this.run(async () => {
        this.purgeJob = await callProject('getDeletionJob', { jobId })
        if (this.purgeJob.status === 'completed') await this.readRecycle()
      })
    },
    restoreProject(item) {
      return this.run(async () => {
        await callProject('restoreProject', { projectId: item.projectId, revision: item.revision })
        await this.readRecycle()
        await this.readProjects()
      })
    },
    restoreTask(item) {
      return this.run(async () => {
        await callProject('restoreTask', { taskId: item.taskId, version: item.version })
        await this.readRecycle()
        await this.readProject(this.project.projectId)
      })
    },
    purgeDue(item) { return Number.isFinite(item.restoreUntil) && item.restoreUntil <= Date.now() },
    confirmPurge(kind, item) {
      uni.showModal({
        title: '永久删除',
        content: '永久删除后无法恢复，确认？',
        success: ({ confirm }) => {
          if (confirm) kind === 'project' ? this.purgeProject(item) : this.purgeTask(item)
        }
      })
    },
    purgeProject(item) {
      return this.run(async () => {
        this.purgeJob = await callProject('purgeProject', { projectId: item.projectId, revision: item.revision })
        await this.readRecycle()
      })
    },
    purgeTask(item) {
      return this.run(async () => {
        this.purgeJob = await callProject('purgeTask', { taskId: item.taskId, version: item.version })
        await this.readRecycle()
      })
    },
    removeTask() {
      const task = this.selected
      if (!task) return
      this.previewTaskRemoval(task, 'delete')
    },
    withdrawPublication() {
      const task = this.selected
      if (!task) return
      this.previewTaskRemoval(task, 'withdraw_publication')
    },
    previewTaskRemoval(task, action) {
      return this.run(async () => {
        const preview = await callProject('previewTaskRemoval', { taskId: task.taskId, action })
        if (preview.taskLocked || !preview.canConfirm) {
          const blocked = (preview.blockingTasks || []).map(item => item.title).join('、')
          this.failure = '无法执行：' + (blocked || '存在已锁定或待处理的后续任务')
          return
        }
        const ok = await new Promise(resolve => uni.showModal({
          title: action === 'delete' ? '删除任务' : '撤回派发',
          content: action === 'delete' ? '删除后任务进入回收站，历史保留。' : '撤回派发后任务退回草稿。',
          success: ({ confirm }) => resolve(confirm)
        }))
        if (!ok) return
        const method = action === 'delete' ? 'deleteTask' : 'withdrawTaskPublication'
        await callProject(method, { taskId: task.taskId, version: preview.version, revision: preview.revision, confirmation: preview.confirmation })
        this.selectedId = ''
        await this.readProject(this.project.projectId)
      })
    },
    deleteProject() {
      const project = this.project
      uni.showModal({
        title: '删除项目',
        content: '项目进入回收站，30 天内可恢复。确认删除「' + project.name + '」？',
        success: ({ confirm }) => {
          if (!confirm) return
          this.run(async () => {
            await callProject('deleteProject', { projectId: project.projectId, revision: project.revision })
            this.project = null
            this.selectedId = ''
            await this.readProjects()
          })
        }
      })
    }
  }
}
</script>

<style scoped>
.workspace{min-height:100vh;background:var(--page);color:var(--ink);font:14px/1.5 "Geist","Inter","Microsoft YaHei UI","PingFang SC",sans-serif}
.layout{display:grid;grid-template-columns:218px minmax(0,1fr);align-items:start}
.layout.rail-collapsed{grid-template-columns:62px minmax(0,1fr)}
.rail{position:sticky;top:0;min-height:100vh;max-height:100vh;overflow:auto;display:flex;flex-direction:column;gap:6px;padding:14px 10px;background:var(--sidebar);border-right:1px solid var(--border-soft);box-sizing:border-box}
.sidebar-head,.wordmark,.workspace-header,.breadcrumbs{display:flex;align-items:center;gap:12px}
.rail>*{flex-shrink:0}
.sidebar-head{margin:0 0 15px}.wordmark{gap:8px;font-size:15px;font-weight:750}
.brand-mark{display:block;width:20px;height:22px;border-radius:61% 10% 62% 40%;background:linear-gradient(45deg,var(--accent-strong),var(--accent-line));transform:skew(-13deg) rotate(-9deg)}
.brand-en{display:block;font-size:9px;color:var(--muted);font-weight:570;margin-top:2px}
.rail-toggle{padding:5px 8px}
.rail-section{display:block;padding:13px 8px 5px;color:var(--muted);font-size:11px;font-weight:700}
.rail-button{display:flex;align-items:center;gap:8px;width:100%;margin:0;padding:7px 8px;text-align:left;background:transparent;color:var(--muted);font-size:13px;line-height:1.5;border-radius:8px;border:1px solid transparent}
.rail-button:hover,.rail-button.current,.rail-create{background:var(--soft);border-color:var(--accent-border);color:var(--accent-strong)}
.rail-button.current{font-weight:680}
.rail-icon{width:19px;flex:none;text-align:center;font-size:16px}
.rail-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rail-count{margin-left:auto;font-size:11px}
.sidebar-foot{margin-top:auto;padding:12px 6px 0;border-top:1px solid var(--border-soft)}
.rail-collapsed .rail-label,.rail-collapsed .rail-section,.rail-collapsed .rail-count,.rail-collapsed .wordmark,.rail-collapsed .rail-projects{display:none}
.main{min-width:0;padding:0 clamp(16px,3vw,44px) 22px}
.workspace-header{min-height:60px;justify-content:space-between;border-bottom:1px solid var(--border-soft);margin-bottom:16px;flex-wrap:wrap}
.breadcrumbs{gap:8px;color:var(--muted);font-size:13px}
.breadcrumbs>text:last-child{font-weight:700;color:var(--ink)}
.mobile-project-picker{display:none}
.overview{display:grid;gap:16px}
.project-hero{position:relative;isolation:isolate;overflow:hidden;display:grid;align-items:center;gap:24px;grid-template-columns:minmax(0,1fr) minmax(220px,32%);min-height:290px;padding:clamp(22px,5vw,70px);box-sizing:border-box;border:1px solid var(--line);border-radius:16px;background:#eff7f1}
.project-hero::before,.project-hero::after{content:"";position:absolute;z-index:-1;pointer-events:none;border-radius:50%}
.project-hero::before{width:82%;height:150%;top:-76%;right:-20%;background:linear-gradient(150deg,#ecf7ec 24%,#b5ded0 76%);transform:rotate(-9deg)}
.project-hero::after{width:78%;height:95%;bottom:-72%;left:-13%;background:#d2eddf;box-shadow:0 0 0 1px #b1d9c8;transform:rotate(-13deg)}
.project-heading .heading{font-size:clamp(27px,3.3vw,46px);letter-spacing:-.035em;text-wrap:balance}
.project-heading .muted{max-width:54ch;margin-top:10px}
.hero-link{display:inline-flex;width:auto;margin-top:19px;color:var(--accent-strong)}
.project-progress{min-width:0;background:rgba(255,255,255,.91);border:1px solid var(--accent-border);border-radius:14px;padding:17px;box-shadow:0 10px 29px #26664c13}
.progress-value{display:flex;align-items:baseline;gap:7px 12px;flex-wrap:wrap;color:var(--muted);font-size:12px}
.progress-value>text:first-child{font-size:39px;font-weight:740;line-height:1.25;color:var(--accent-strong);font-variant-numeric:tabular-nums}
.progress-track{height:6px;border-radius:9px;background:var(--progress-track);overflow:hidden;margin:9px 0}
.progress-track>view{height:100%;background:var(--accent);border-radius:9px}
.progress-meta{display:flex;flex-wrap:wrap;gap:10px 18px;color:var(--muted);font-size:12px}
.attention-link{justify-content:space-between;margin-top:8px;border-color:var(--border-soft)}
.between,.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.between{justify-content:space-between}
.heading{display:block;font-size:27px;font-weight:760;line-height:1.22;letter-spacing:-.02em;overflow-wrap:anywhere;color:var(--ink)}
.muted,.hint{display:block;color:var(--muted);line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
.muted{margin-top:5px}.hint{font-size:12px;margin:4px 0}
.metric{font-size:12px;color:var(--muted);padding-inline:5px;white-space:nowrap}
.metric text{font-size:20px;font-weight:740;color:var(--accent-strong)}
.plain,.task-row{margin:0;font-size:13px;line-height:1.45;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:6px;font-family:inherit}
.plain{padding:5px 9px;font-weight:650;white-space:nowrap}
.plain.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.plain.light{color:var(--accent)}
.plain[disabled]{opacity:.48}
.plain::after,.task-row::after,.rail-button::after{border:0}
.panel,.task-pane{background:var(--paper);border:1px solid var(--line);border-radius:12px;box-shadow:0 2px 9px #24382c0a}
.plan{display:grid;align-items:start;grid-template-columns:minmax(0,1fr);gap:14px;min-width:0}
.plan.details-expanded{grid-template-columns:minmax(0,1fr) clamp(248px,23vw,315px)}
.panel{padding:18px}
.empty .plain{margin-top:12px}
.task-pane{min-width:0;overflow:hidden}
.pane-toolbar{display:flex;flex-wrap:wrap;gap:5px;padding:9px;border-bottom:1px solid var(--line);background:var(--raised)}
.pane-toolbar [aria-pressed="true"]{color:var(--accent-strong);background:var(--soft)}
.pane-locate{margin-left:auto}
.task-list,.inspector{padding:13px;min-width:0;max-height:65vh;overflow:auto}
.list-tools{display:flex;flex-direction:column;gap:7px;margin-bottom:10px}
.filter-control{display:inline-block;cursor:pointer}
.section-title{font-size:15px;font-weight:740;overflow-wrap:anywhere;color:var(--ink)}
.task-row{display:flex;align-items:center;gap:9px;width:100%;padding:9px 10px;text-align:left;border-color:transparent;border-radius:7px;white-space:normal;overflow-wrap:anywhere;box-shadow:none}
.task-row-copy{flex:1;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:1px}
.task-row .hint{margin:0}
.task-row:hover,.plain:hover{border-color:var(--accent-line)}
.task-name{display:block;font-size:13px;font-weight:700;overflow-wrap:anywhere}
.badge{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;padding:1px 5px;border-radius:4px;background:var(--state-neutral-bg);color:var(--state-neutral-ink);font-size:11px;font-weight:680}
.badge::before{content:"";width:4px;height:4px;border-radius:50%;background:currentColor}
.facts{display:grid;grid-template-columns:72px 1fr;gap:9px;margin:14px 0;font-size:13px;overflow-wrap:anywhere}
.facts>text:nth-child(odd){color:var(--muted)}
.subsection{border-top:1px solid var(--line);padding-top:11px;margin-top:12px}
.task-actions{margin-top:12px}
.record{border:1px solid var(--line);border-radius:8px;padding:13px;margin-top:9px;background:var(--raised)}
.record .toolbar{margin-top:6px}
.scrim{position:fixed;inset:0;z-index:30;display:grid;place-items:center;padding:12px;background:#233e3457}
.dialog{width:min(560px,100%);max-height:88vh;overflow:auto;padding:20px;background:var(--paper);border:1px solid var(--line);box-shadow:0 16px 75px #25382f38;border-radius:12px;box-sizing:border-box}
.dialog .section-title{font-size:19px}
.dialog-actions{justify-content:flex-end;margin-top:13px}
.label{display:block;margin:8px 0 4px;font-size:12px;color:var(--muted);font-weight:600}
.input{display:block;width:100%;min-height:38px;background:var(--raised);border:1px solid var(--line);border-radius:5px;color:var(--ink);padding:6px 8px;box-sizing:border-box;font-size:14px;font-family:inherit}
textarea.input{height:60px;min-height:57px;resize:vertical}
.split{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.check{display:inline-flex;align-items:center;gap:4px;margin:4px 10px 4px 0;font-size:12px}
.error{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--danger);background:var(--danger-bg);border:1px solid var(--danger-line);border-radius:5px;padding:7px 8px;margin:8px 0}
@media(max-width:1000px){
  .layout{grid-template-columns:166px minmax(0,1fr)}
  .plan.details-expanded{grid-template-columns:minmax(0,1fr)}
  .task-list,.inspector{max-height:none}
}
@media(max-width:690px){
  .layout,.layout.rail-collapsed{display:block}
  .rail{position:static;min-height:auto;max-height:none;display:flex;flex-direction:row;align-items:center;flex-wrap:wrap;padding:8px;border-right:0;border-bottom:1px solid var(--border-soft)}
  .sidebar-head{margin:0}.rail-nav{display:flex;flex-wrap:wrap;gap:4px}.rail-button{width:auto}
  .rail .rail-section,.rail-projects,.sidebar-foot,.rail-toggle{display:none}
  .rail .sidebar-head{margin:0}
  .rail-collapsed .rail-label,.rail-collapsed .wordmark{display:revert}
  .main{padding:0 9px 16px}.workspace-header{padding:7px 0;gap:5px}
  .mobile-project-picker{display:block;max-width:135px;color:var(--accent-strong);font-size:12px}
  .mobile-project-picker .project-switch{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .project-hero{grid-template-columns:minmax(0,1fr);gap:17px}.split{grid-template-columns:1fr}
}
/* 头像与协作视觉 */
.mast-user{display:flex;align-items:center;gap:8px;color:var(--ink);font-size:12px;font-weight:600;cursor:pointer}
.sidebar-foot:hover{background:var(--soft);border-radius:8px}
.mast-user-name{max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fact-person,.fact-reviewers{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}
.fact-person text,.fact-reviewers text{overflow-wrap:anywhere}
.member-id{display:flex;align-items:center;gap:11px;min-width:0}
.member-copy{min-width:0;display:flex;flex-direction:column;gap:3px}
.member-copy .row{justify-content:flex-start}
.member-record{flex-wrap:wrap}

/* 状态徽标着色（对齐 demo 的 tag 状态体系） */
.badge.approved{background:var(--state-pass-bg);color:var(--state-pass-ink)}
.badge.ready,.badge.in_progress{background:var(--state-active-bg);color:var(--state-active-ink)}
.badge.waiting,.badge.scheduled{background:var(--state-wait-bg);color:var(--state-wait-ink)}
.badge.pending_review,.badge.recheck{background:var(--state-review-bg);color:var(--state-review-ink)}
.badge.changes_requested{background:var(--state-changes-bg);color:var(--state-changes-ink)}
.badge.draft{background:var(--state-neutral-bg);color:var(--state-neutral-ink)}
.badge.role{background:var(--soft);color:var(--accent-strong)}
.badge.role.owner{background:var(--state-wait-bg);color:var(--state-wait-ink)}
.badge.role.admin{background:var(--state-review-bg);color:var(--state-review-ink)}

/* 任务行选中态与状态描边 */
.task-row.active{background:var(--soft);color:var(--accent-strong)}
.task-row.approved{border-left:3px solid var(--state-pass-ink)}
.task-row.in_progress{border-left:3px solid var(--state-active-ink)}
.task-row.waiting,.task-row.scheduled{border-left:3px solid var(--state-wait-ink)}
.task-row.pending_review,.task-row.recheck,.task-row.changes_requested{border-left:3px solid var(--state-review-ink)}
.task-row.draft{border-left:3px solid var(--state-neutral-ink)}
</style>
