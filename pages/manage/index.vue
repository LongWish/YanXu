<template>
  <view class="yx-final" :data-theme="themes[themeIndex].id" :class="{'motion-paused': !motion}">
  <div class="desktop-shell" :class="{ 'rail-collapsed': sidebarCollapsed }">
  <workbench-sidebar :items="tabs.filter(item => !item.extra)" :projects="projects" :tab="tab" :project-id="project?.projectId"
    :actor="actorName" :avatar="avatars[viewerUid]" :manager="manager" :logged-in="!!viewerUid" :can-search="!!project && !busy"
    :busy="busy" :collapsed="sidebarCollapsed" :expanded="expanded" :review-count="myReviews.length"
    @toggle="sidebarCollapsed = !sidebarCollapsed" @create="viewerUid ? editProject(false) : goAccount()" @search="focusTaskSearch"
    @navigate="navigate" @projects="toggleProjectList" @select-project="switchProject" @account="goAccount"
    @join="showPersonalJoin" @password="changePassword" @logout="signOut" />
  <main class="workspace-main">
    <header class="workspace-header">
      <div class="workspace-location"><span>工作台</span><span>/</span><strong>{{ tabs.find(item => item.id === tab)?.title }}</strong>
        <span v-if="project && !['personal','recycle','account','detail'].includes(tab)" class="role-label">{{ roleLabels[project.role] }}</span>
      </div>
      <div class="workspace-actions">
        <workbench-select v-model="themeIndex" :options="themes" label-key="name" label="视觉主题" appearance="theme" />
        <button v-if="tab === 'overview'" class="wb-control is-quiet motion-toggle" :aria-pressed="motion" @click="motion = !motion"><i>≋</i> 背景动效</button>
        <button v-if="project && ['overview','plan','delivery'].includes(tab)" class="wb-control is-quiet" @click="tab = 'members'">项目成员</button>
        <button v-if="project && !['personal','recycle','account','detail'].includes(tab)" class="wb-control" :disabled="busy" @click="editProject(true)">项目设置</button>
      </div>
      <workbench-loading v-if="busy" :label="pendingLabel" />
    </header>
        <view v-if="failure && !dialog && tab !== 'account'" class="error" role="alert">{{ failure }}</view>
        <view v-if="!sessionReady || (busy && !projectsReady && tab !== 'account')" class="panel empty initial-load" aria-hidden="true">
          <span></span><span></span>
        </view>
        <view v-else-if="!viewerUid" class="panel empty">
          <text class="heading">尚未登录</text>
          <text class="muted">请点击左下角头像登录，登录后即可管理项目。</text>
          <button class="primary" @click="goAccount">去登录</button>
        </view>
        <workbench-account v-else-if="tab === 'account'" :key="viewerUid" :uid="viewerUid" :name="actorName" :busy="busy"
          @join="showPersonalJoin" @password="changePassword" @logout="signOut" />
        <view v-else-if="!projectsReady && failure" class="panel empty">
          <button class="wb-control" @click="load">重新读取项目</button>
        </view>
        <template v-else>
        <personal-desk v-if="tab === 'personal' || (tab === 'detail' && detailBack === 'personal')" v-show="tab === 'personal'"
          ref="personalDesk" :revision="refreshId" :projects="projects" :actor="actorName" :uid="viewerUid"
          :project-id="project?.projectId" :busy="busy" @joined="personalJoined" @left="personalLeft" @project="switchProject"
          @invite="newInvite" @completion="setProjectCompletion" @detail="openTask" @changed="updateTaskViews($event, false)" />
        <project-delivery v-if="project && (tab === 'delivery' || (tab === 'detail' && detailBack === 'delivery'))"
          v-show="tab === 'delivery'" :key="project.projectId" :manager="manager"
          :uid="viewerUid" :tasks="published" :reviews="reviews" :member-names="names" :request="deliveryRequest"
          @open="openTask" @changed="updateTaskViews" />
        <section v-if="tab === 'detail' && detailId" class="detail-view">
          <component :is="'button'" class="wb-control is-quiet" type="button" :disabled="busy" @click="backFromTask">← 返回{{ detailBackTitle }}</component>
          <task-detail :key="detailId" :id="detailId" :requested-version="detailVersion" :uid="viewerUid" :revision="detailTaskVersion" :workspace-busy="busy"
            @open="openTask" @navigate="openTaskContext" @manage="manageTask" @changed="updateTaskViews" />
        </section>
        <view v-else-if="!project && !['personal','recycle'].includes(tab)" class="panel empty">
          <text class="heading">还没有项目</text>
          <text class="muted">创建项目后，即可分配任务和编排依赖。</text>
          <button class="primary" @click="editProject(false)">新建项目</button>
          <button class="wb-control" @click="showPersonalJoin">邀请码加入</button>
        </view>
        <template v-else>

      <section v-if="tab === 'overview' && project" class="intro">
        <div class="hero" @pointermove="moveLight" @pointerleave="light = {}" @click="ripple" :style="motion ? light : {}">
          <div class="hero-art" aria-hidden="true">
          <div class="theme-art" data-art="mint">
            <i class="orbit orbit-wide"></i><i class="orbit orbit-tight"></i>
            <div class="folds"><i class="fold fold-top"></i><i class="fold fold-under"></i><i class="fold fold-lower"></i></div>
            <i class="light-field"></i>
          </div>
          <div class="theme-art" data-art="amber">
            <i class="wind-haze"></i>
            <div class="wind-contours"><i></i><i></i><i></i><i></i></div>
            <div class="wind-ribbons"><i></i><i></i><i></i></div>
          </div>
          <div class="theme-art" data-art="space">
            <i class="space-light"></i><i class="space-planet"></i>
            <div class="space-orbits"><i></i><i></i><i></i></div>
          </div>
          <div id="hero-ripples"></div>
        </div>

        <div class="project-heading">
          <h1>{{ project.name }}</h1>
          <p>{{ project.goal }}{{ project.dueAt ? ' · 项目截止 ' + formatTime(project.dueAt) : '' }}</p>
          <button class="outline-link" @click.stop="tab = 'plan'">打开工作网络 <span>→</span></button>
        </div>
        <div class="overview-progress">
          <h2>项目进度</h2>
          <p class="overview-progress-value"><strong>{{ progressPercent }}<small>%</small></strong><span>{{ progress?.approved || 0 }} / {{ progress?.total || 0 }} 项已通过</span></p>
          <view class="completion"><view :style="{width:progressPercent + '%'}" /></view>
          <p class="overview-progress-detail"><span>处理中 <strong>{{ (progress?.counts?.in_progress || 0) + (progress?.counts?.changes_requested || 0) }}</strong></span><span>可开始 <strong>{{ progress?.counts?.ready || 0 }}</strong></span></p>
          <p class="overview-workflow">新任务默认 · {{ project.workflow?.startMode === 'automatic' ? '自动开工' : '手动开工' }} · {{ project.workflow?.reviewMode === 'executor' ? '提交即完成' : '需要审核' }}</p>
        </div>
      </div>
      <section class="overview-attention">
        <div class="attention-header"><h2>需要关注</h2></div>
        <div id="attention-list">
          <section class="attention-group" v-for="group in attention" :key="group.title">
            <div class="attention-group-heading"><h3>{{ group.title }}</h3><span>{{ group.items.length }} 项</span></div>
            <ul class="attention-rows">
              <li v-for="item in group.items.slice(0,3)" :key="item.taskId">
                <button class="attention-row" @click="group.trace ? traceTask(item) : openDelivery(item.taskId)">
                  <span><strong>{{ item.title }}</strong><small>{{ names[item.assigneeUid] }} · {{ statusLabels[item.status] }}</small></span>
                  <span class="attention-action">{{ group.trace ? '查看依赖' : '查看任务' }} <i>→</i></span>
                </button>
              </li>
            </ul>
            <button v-if="group.items.length > 3" class="text-button attention-more" @click="showGroup(group)">查看全部 {{ group.items.length }} 项 →</button>
          </section>
          <div v-if="!attention.length" class="attention-empty">
            <p>{{ tasks.length ? '当前没有待处理的审核，也没有被前置任务卡住的事项。' : '项目还没有任务。' }}</p>
            <button v-if="manager && !tasks.length" class="primary" @click="editTask(null)">新建第一项任务</button>
          </div>
        </div>
      </section>
      </section>
          <view v-else-if="tab === 'plan'" class="plan" :class="{'details-expanded': taskPaneOpen}">
            <plan-graph ref="workGraph" :key="layoutKey || project.projectId" :layout-key="layoutKey" :tasks="orderedTasks" :names="names" :avatars="avatars" :selected-id="selectedId" :editable="manager && !busy" @create="editTask(null)"
              @select="inspectTask" @open="openTask" @connect="connect" @disconnect="disconnect" :notice="dependencyNotice"
              :pane-open="taskPaneOpen" :manager="manager" @toggle="taskPaneOpen = !taskPaneOpen" />
            <aside v-if="taskPaneOpen" id="workbench-task-pane" class="task-pane" aria-label="任务面板">
              <header class="pane-toolbar" role="group" aria-label="任务面板视图">
                <button class="wb-control is-quiet" aria-controls="task-pane-index" :aria-pressed="taskPaneView === 'list'" @click="taskPaneView = 'list'">任务索引</button>
                <button class="wb-control is-quiet" aria-controls="task-pane-detail" :aria-pressed="taskPaneView === 'detail'" @click="taskPaneView = 'detail'">当前任务</button>
                <button class="text-button pane-locate" :disabled="!selected" title="在图中定位当前任务" @click="$refs.workGraph?.locate(selected)">定位</button>
              </header>
              <section v-if="taskPaneView === 'list'" id="task-pane-index" class="task-list pane-in" aria-label="任务索引">
                <div class="list-tools">
                  <component :is="'input'" id="workbench-task-search" ref="taskSearch" class="wb-input task-search" type="text" :value="taskQuery"
                    placeholder="搜索任务、执行人" aria-label="搜索任务、执行人" @input="taskQuery = $event.target.value" @keydown.enter="selectFirstTask" />
                  <workbench-select v-model="taskFilterIndex" :options="taskFilters" label-key="label" label="任务状态" appearance="compact" />
                  <output class="task-count" aria-live="polite">{{ visibleTasks.length }} / {{ tasks.length }}</output>
                </div>
                <div class="list-extras" aria-label="进一步筛选">
                  <workbench-date v-model="taskDate" label="任务索引截止日期" placeholder="截止日期" compact />
                  <button class="wb-control is-quiet" :aria-pressed="taskDate === today()" @click="taskDate = taskDate === today() ? '' : today()">今日到期</button>
                  <button class="wb-control is-quiet" :aria-pressed="onlyMine" @click="onlyMine = !onlyMine">只看我的</button>
                </div>
                <div class="task-index-results">
                  <p v-if="!tasks.length" class="empty">项目还没有任务。</p>
                  <p v-else-if="!visibleTasks.length" class="empty">没有符合条件的任务。</p>
                  <div v-for="(item,index) in visibleTasks" :key="item.taskId" class="index-entry" :class="{ 'is-current': item.taskId === selectedId }">
                    <button v-if="batchMode && manager && withdrawable(item)" class="text-button index-check" :aria-pressed="checked.includes(item.taskId)"
                      :aria-label="'选择 ' + item.title" @click="toggleCheck(item.taskId)">{{ checked.includes(item.taskId) ? '☑' : '☐' }}</button>
                    <button class="task-select" :aria-current="item.taskId === selectedId ? 'true' : undefined" @click="inspectTask(item.taskId)">
                      <strong>{{ item.title }}</strong>
                      <span class="row-meta"><small>{{ names[item.assigneeUid] || '待分配' }} {{ taskDate ? formatTime(item.dueAt).slice(-5) : '' }}</small><span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span></span>
                    </button>
                    <div v-if="manager && !taskDate && !batchMode" class="index-order">
                      <button class="text-button" title="本机上移" :disabled="!index" @click="moveTask(index,-1)">↑</button>
                      <button class="text-button" title="本机下移" :disabled="index === visibleTasks.length-1" @click="moveTask(index,1)">↓</button>
                    </div>
                  </div>
                </div>
                <footer v-if="manager && tasks.length" class="list-footer">
                  <button v-if="!batchMode" class="secondary batch" @click="batchMode = true; checked = []">多选撤回</button>
                  <template v-else>
                    <div class="batch-controls">
                      <workbench-select :options="batchActions" label-key="label" label="撤回方式" appearance="compact"
                        :model-value="batchActionIndex" :disabled="busy" @update:model-value="batchActionIndex = $event; checked = []" />
                      <button class="text-button" :disabled="busy" @click="batchMode = false; checked = []">取消多选</button>
                    </div>
                    <button class="secondary batch" :disabled="busy || !checked.length" @click="withdrawChecked">逐项预览撤回（{{ checked.length }}）</button>
                  </template>
                </footer>
              </section>
              <task-inspector v-else id="task-pane-detail" class="pane-in" :selected="selected" :tasks="tasks" :members="directory.byUid" :busy="busy" :manager="manager"
                @select="selectedId = $event" @detail="openTask" @delivery="openDelivery" @manage="manageTask" />
            </aside>
          </view>

          <view v-else-if="tab === 'members'" class="panel">
            <button v-if="!owner" class="secondary" @click="leave">退出项目</button>
            <view class="between"><text class="section-title">项目成员</text><button v-if="owner && !personalProject" class="wb-control" :disabled="busy" @click="newInvite(project)">管理邀请码</button></view>
            <view v-for="member in members" :key="member.uid" class="record between member-record">
              <view class="member-id">
                <member-avatar :src="member.avatar" :name="member.nickname" :size="34" :role="member.role" />
                <view class="member-copy">
                  <view class="row"><text class="task-name">{{ member.nickname }}</text><text class="badge role" :class="member.role">{{ roleLabels[member.role] }}</text></view>
                  <text class="hint">待办 {{ memberTodo(member.uid) }} · 待审 {{ memberCount(member.uid,'pending_review') + memberCount(member.uid,'recheck') }} · 逾期 {{ progress?.byAssignee?.find(row => row.uid === member.uid)?.overdue || 0 }} · 已通过 {{ memberCount(member.uid, 'approved') }} · 加入于 {{ formatTime(member.joinedAt) }}</text>
                </view>
              </view>
              <view v-if="owner && !personalProject && member.role !== 'owner'" class="toolbar">
                <button class="wb-control" :disabled="busy" @click="callMember('setMemberRole', member, { role: member.role === 'admin' ? 'member' : 'admin' })">{{ member.role === 'admin' ? '撤销管理员' : '设为管理员' }}</button>
                <button class="wb-control" :disabled="busy" @click="confirmMember('transferProjectOwner', member, '转让组长')">转让组长</button>
                <button class="wb-control is-danger" :disabled="busy" @click="confirmMember('removeProjectMember', member, '移出项目')">移出项目</button>
              </view>
            </view>
            <project-member-history v-if="owner && formerMembers.length" :key="project.projectId" :members="formerMembers"
              :notice="memberRejoinNotice" :busy="busy" @set-rejoin="setMemberRejoin" />
          </view>

          <view v-else-if="tab === 'activity'" class="single-panel project-activity">
            <div class="activity-heading">
              <div><h2>项目动态</h2><p>{{ unreadActivityCount }} 条未读 · {{ activity.length }} 条通知</p></div>
              <div class="activity-actions">
                <button class="wb-control" :aria-pressed="unread" @click="unread = !unread">只看未读</button>
                <button class="wb-control" :disabled="busy || activity.length === unreadActivityCount" @click="clearReadActivity">清空已读</button>
                <button class="wb-control" :disabled="busy" @click="refreshTab">刷新</button>
              </div>
            </div>
            <button class="activity-row" v-for="item in messages" :key="item.notificationId" :class="{ 'is-unread': !item.readAt }" @click="readMessage(item)">
              <span class="activity-content"><strong>{{ item.taskTitle || item.projectName }}</strong>
                <small>{{ notificationLabels[item.type] || '任务动态' }}</small>
              </span>
              <span class="activity-meta"><span class="activity-state">{{ item.readAt ? '已读' : '未读' }}</span>
                <small>{{ formatTime(item.createdAt) }}</small>
              </span>
            </button>
            <p v-if="!messages.length" class="empty">{{ busy ? '正在读取通知…' : unread ? '当前没有未读通知。' : '暂无通知。' }}</p>
          </view>
          <view v-else-if="tab === 'recycle'" class="single-panel">
            <view class="between"><text class="section-title">最近删除</text><button class="wb-control" :disabled="busy" @click="loadRecycle">刷新</button></view>
            <text class="label">已删除的项目</text>
            <view v-for="item in deletedProjects" :key="item.projectId" class="record between">
              <view><text class="task-name">{{ item.name }}</text><text class="hint">删除于 {{ formatTime(item.deletedAt) }} · 恢复期至 {{ formatTime(item.restoreUntil) }}</text></view>
              <view class="toolbar">
                <button v-if="!item.purgeJobId && !purgeDue(item)" class="wb-control" :disabled="busy" @click="restoreProject(item)">恢复</button>
                <button v-else-if="item.purgeJobId" class="wb-control" :disabled="busy" @click="readDeletionJob(item.purgeJobId)">清理进度</button>
                <button v-if="!item.purgeJobId && purgeDue(item)" class="wb-control is-danger" :disabled="busy" @click="confirmPurge('project', item)">永久删除</button>
              </view>
            </view>
            <text v-if="!deletedProjects.length" class="hint">{{ busy ? '正在读取…' : '没有已删除的项目。' }}</text>
            <text class="label">已删除的任务</text>
            <view v-for="item in deletedTasks" :key="item.taskId" class="record between">
              <view><text class="task-name">{{ item.title }}</text><text class="hint">删除于 {{ formatTime(item.deletedAt) }} · 恢复期至 {{ formatTime(item.restoreUntil) }} · 原状态 {{ statusLabels[item.status] || item.status }}</text></view>
              <view class="toolbar">
                <button v-if="!item.purgeJobId && !purgeDue(item)" class="wb-control" :disabled="busy" @click="openRestoreTask(item)">恢复</button>
                <button v-else-if="item.purgeJobId" class="wb-control" :disabled="busy" @click="readDeletionJob(item.purgeJobId)">清理进度</button>
                <button v-if="owner && !item.purgeJobId && purgeDue(item)" class="wb-control is-danger" :disabled="busy" @click="confirmPurge('task', item)">永久删除</button>
              </view>
            </view>
            <text v-if="!deletedTasks.length" class="hint">{{ busy ? '正在读取…' : '没有已删除的任务。' }}</text>
            <text v-if="purgeJob" class="hint">{{ purgeJob.status === 'completed' ? '永久删除完成' : '云端清理中' }}</text>
          </view>
        </template>
        </template>
  </main>
  </div>

    <view v-if="dialog" class="scrim" @click.self="close" @keydown.esc.stop.prevent="close">
      <view ref="dialogPanel" class="dialog" :class="{ 'project-mode-dialog': dialog.kind === 'project' && dialog.step === 'mode', 'task-form-dialog': taskDialog }"
        role="dialog" aria-modal="true" :aria-label="dialog.title" tabindex="-1" @keydown.tab="trapDialogFocus">
        <view class="between">
          <view v-if="dialog.kind === 'project' && dialog.step === 'mode'" class="mode-heading">
            <text class="mode-spark" aria-hidden="true">✦</text>
            <view>
              <text class="section-title">{{ dialog.title }}</text>
              <text class="mode-intro">先为项目选一个合适的起点，再写下你想完成的事。</text>
            </view>
          </view>
          <text v-else class="section-title">{{ dialog.title }}</text>
          <button class="wb-control" :disabled="busy" @click="close">关闭</button>
        </view>
        <view v-if="failure && !taskDialog" class="error" role="alert">{{ failure }}</view>
        <template v-if="dialog.kind === 'project'">
          <template v-if="dialog.step === 'mode'">
            <project-mode-picker :model-value="dialog.mode" :disabled="busy" @update:model-value="selectProjectMode" />
            <view class="toolbar dialog-actions mode-actions">
              <button class="wb-control is-quiet" :disabled="busy" @click="close">取消</button>
              <button class="primary" :disabled="busy" @click="advanceProjectSetup">继续</button>
            </view>
          </template>
          <project-form v-else :value="dialog" :readonly="Boolean(dialog.id && !owner)" :busy="busy"
            @change="updateProjectDraft" @back="returnToProjectModes" @save="saveProject" @delete="deleteProject" @close="close" />
        </template>
        <task-form v-else-if="taskDialog" :value="dialog" :members="memberChoices" :reviewers="reviewerChoices"
          :personal="personalProject" :can-handoff="owner && dialog.canExtend" :busy="busy" :error="failure"
          @change="Object.assign(dialog, $event)" @assignee="pickAssignee" @save="saveTask" @handoff="openHandoff(dialog.id)" />
        <template v-else-if="dialog.kind === 'risk'">
          <p v-if="dialog.batch" class="hint">{{ dialog.batch.index }} / {{ dialog.batch.total }} · {{ taskNames[dialog.id] }}</p>
          <template v-if="dialog.action === 'update_review_basis' && !dialog.link">
            <component :is="'label'" for="review-deliverable" class="label">交付物</component>
            <component :is="'textarea'" id="review-deliverable" class="wb-textarea" :value="dialog.deliverable" maxlength="4000"
              :disabled="busy" @input="updateReviewFields({ deliverable: $event.target.value })" />
            <component :is="'label'" for="review-criteria" class="label">验收要求</component>
            <component :is="'textarea'" id="review-criteria" class="wb-textarea" :value="dialog.acceptanceCriteria" maxlength="4000"
              :disabled="busy" @input="updateReviewFields({ acceptanceCriteria: $event.target.value })" />
            <text class="label">前置任务</text>
            <workbench-check-list :options="taskOptions" :model-value="dialog.prerequisiteIds" label="前置任务" value-key="taskId"
              label-key="title" :disabled="busy" @update:model-value="updateReviewFields({ prerequisiteIds: $event })" />
          </template>
          <template v-if="dialog.link">
            <p class="review-link">{{ dialog.graphChange }}</p>
            <text class="hint">保存后的前置任务：{{ dialog.prerequisiteIds.map(id => taskNames[id] || id).join('、') || '无' }}</text>
            <text class="hint">正式前置参与成果复核。确认变更后才会写入工作网络。</text>
          </template>
          <p v-if="dialog.reviewNotice" class="hint" role="status">{{ dialog.reviewNotice }}</p>
          <view v-if="dialog.preview" class="record">
            <text class="section-title">影响范围</text>
            <view v-for="item in dialog.preview.impacts" :key="item.taskId" class="muted">
              <text>{{ item.title }} · {{ statusLabels[item.fromStatus] || item.fromStatus }}<template v-if="item.fromStatus !== item.toStatus"> → {{ statusLabels[item.toStatus] || item.toStatus }}</template></text>
              <text v-if="item.blockingTaskIds?.length" class="hint">等待前置通过：{{ item.blockingTaskIds.map(id => taskNames[id] || '未加载的任务').join('、') }}</text>
            </view>
            <text v-if="!dialog.preview.impacts.length" class="hint">没有受影响的成果状态。</text>
            <text v-if="!dialog.preview.canConfirm" class="hint">变更尚未生效。请项目组长在自己的工作台按相同内容重新预览并确认。</text>
          </view>
          <template v-if="dialog.preview?.canConfirm || (!dialog.preview && dialog.reasonRevealed)">
            <label class="label" for="review-change-reason">变更原因（确认时必填）</label>
            <component :is="'textarea'" id="review-change-reason" class="wb-textarea" :value="dialog.reason" maxlength="4000"
              required :disabled="busy" @input="dialog.reason = $event.target.value" />
          </template>
          <view class="toolbar dialog-actions">
            <button class="wb-control" :disabled="busy" @click="previewRisk">预览影响</button>
            <button v-if="dialog.preview?.canConfirm" class="primary" :disabled="busy || !dialog.reason.trim()" @click="confirmRisk">确认变更</button>
          </view>
        </template>
        <template v-else-if="dialog.kind === 'handoff'">
          <text class="label">接手成员</text>
          <workbench-select :options="handoffChoices" label-key="nickname" label="接手成员"
            :model-value="handoffChoices.findIndex(item => item.uid === dialog.assigneeUid)" :disabled="busy" @update:model-value="dialog.assigneeUid = handoffChoices[$event].uid" />
          <view class="toolbar dialog-actions"><button class="primary" :disabled="busy || !dialog.assigneeUid" @click="saveHandoff">确认交接</button></view>
        </template>
        <template v-else-if="dialog.kind === 'restore-task'">
          <p class="hint">任务会恢复到工作网络。原前置任务须仍可用。</p>
          <template v-if="dialog.reconnectOptions.length">
            <text class="label">重新连接可用的后续任务（选填）</text>
            <workbench-check-list v-model="dialog.reconnect" :options="dialog.reconnectOptions" label="恢复后续依赖"
              value-key="taskId" label-key="title" :disabled="busy" />
          </template>
          <p v-if="dialog.missingLinks" class="hint">另有 {{ dialog.missingLinks }} 条原后续依赖因任务状态或权限无法恢复。</p>
          <template v-if="dialog.adjustable">
            <text class="label">恢复时调整执行人（选填）</text>
            <workbench-select :options="restoreMemberChoices" label-key="nickname" label="恢复时调整执行人"
              :model-value="restoreMemberChoices.findIndex(item => item.uid === dialog.assigneeUid)"
              :disabled="busy" @update:model-value="dialog.assigneeUid = restoreMemberChoices[$event].uid" />
            <label for="restore-due-time" class="label">恢复时调整截止时间（选填）</label>
            <workbench-date v-model="dialog.dueAt" input-id="restore-due-time" label="恢复时调整截止时间"
              placeholder="选择截止时间" with-time :disabled="busy" />
          </template>
          <view class="toolbar dialog-actions"><button class="primary" :disabled="busy" @click="restoreTask">确认恢复</button></view>
        </template>
        <template v-else-if="dialog.kind === 'password'">
          <component :is="'label'" for="password-current" class="label">旧密码</component>
          <component :is="'input'" id="password-current" class="wb-input" :value="dialog.oldPassword" type="password" maxlength="20"
            autocomplete="current-password" placeholder="请输入旧密码" :disabled="busy" @input="dialog.oldPassword = $event.target.value" />
          <component :is="'label'" for="password-next" class="label">新密码</component>
          <component :is="'input'" id="password-next" class="wb-input" :value="dialog.newPassword" type="password" maxlength="20"
            autocomplete="new-password" placeholder="6–20 位" :disabled="busy" @input="dialog.newPassword = $event.target.value" />
          <component :is="'label'" for="password-repeat" class="label">确认新密码</component>
          <component :is="'input'" id="password-repeat" class="wb-input" :value="dialog.newPassword2" type="password" maxlength="20"
            autocomplete="new-password" placeholder="再次输入新密码" :disabled="busy" @input="dialog.newPassword2 = $event.target.value" />
          <view class="toolbar dialog-actions"><button class="primary" :disabled="busy" @click="submitPassword">确认修改</button></view>
        </template>

      </view>
    </view>
    <workbench-confirm ref="confirmation" />
    <workbench-invite :key="viewerUid" :project="inviteProject" @close="inviteProject = null" @generated="syncInvitedProject" />
  </view>
</template>

<script>
import '@/styles/workbench.css'
import '@/styles/workbench-controls.css'
import '@/styles/workbench-task-pane.css'
import WorkbenchInvite from '@/components/workbench-invite/workbench-invite.vue'
import WorkbenchLoading from '@/components/workbench-loading/workbench-loading.vue'
import PersonalDesk from './personal.vue'
import WorkbenchSidebar from '@/components/workbench-sidebar/workbench-sidebar.vue'
import WorkbenchAccount from '@/components/workbench-account/workbench-account.vue'
import WorkbenchSelect from '@/components/workbench-select/workbench-select.vue'
import WorkbenchDate from '@/components/workbench-date/workbench-date.vue'
import TaskInspector from '@/components/task-inspector/task-inspector.vue'
import TaskDetail from '@/components/task-detail/task-detail.vue'
import ProjectDelivery from '@/components/project-delivery/project-delivery.vue'
import ProjectModePicker from '@/components/project-mode-picker/project-mode-picker.vue'
import ProjectForm from '@/components/project-form/project-form.vue'
import TaskForm from '@/components/task-form/task-form.vue'
import ProjectMemberHistory from '@/components/project-member-history/project-member-history.vue'
import WorkbenchCheckList from '@/components/workbench-check-list/workbench-check-list.vue'
import WorkbenchConfirm from '@/components/workbench-confirm/workbench-confirm.vue'
import PlanGraph from '@/components/plan-graph/plan-graph.vue'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import { dateParts, notificationLabels, callProject, listAll, requestId, statusLabels, roleLabels, formatTime, memberDirectory, workflowSettings, workflowMode } from '@/services/project.js'
import { formatDependencyError } from '@/services/task-network.mjs'
import { mutations, store } from '@/uni_modules/uni-id-pages/common/store.js'
import { currentSessionUid, isSessionError, loginUrl } from '@/services/session.js'
import { savedMotion, savedThemeIndex, themes } from '@/services/appearance.js'

const editablePlan = ['draft', 'waiting', 'ready', 'scheduled']
const reviewStates = ['pending_review', 'recheck', 'approved']

function fieldTime(text, previous) {
  if (!text.trim()) return null
  const normalized = text.trim().replace('T', ' ')
  if (previous != null && normalized === formatTime(previous)) return previous
  const value = Date.parse(normalized.replace(' ', 'T') + ':00+08:00')
  if (!Number.isFinite(value) || formatTime(value) !== normalized) throw new Error('请选择有效的北京时间')
  return value
}

function valuesBy(items, key, value) {
  return Object.fromEntries(items.map(item => [item[key], item[value]]))
}

export default {
  components: { WorkbenchInvite, WorkbenchLoading, WorkbenchSidebar, WorkbenchAccount, WorkbenchSelect, WorkbenchDate, PersonalDesk, TaskInspector, TaskDetail, ProjectDelivery, PlanGraph, MemberAvatar, ProjectModePicker, ProjectForm, TaskForm, ProjectMemberHistory, WorkbenchCheckList, WorkbenchConfirm },
  data() {
    return {
      tabs: [
        {id:'personal', title:'个人工作台', icon:'personal'}, {id:'overview', title:'项目概览', icon:'overview'},
        {id:'plan', title:'工作网络', icon:'plan'}, {id:'delivery', title:'成果与审核', icon:'review'},
        {id:'account', title:'我的账户', extra:true}, {id:'detail', title:'任务详情', extra:true},
        {id:'members', title:'项目成员', extra:true}, {id:'activity', title:'项目动态', icon:'log'},
        {id:'recycle', title:'最近删除', icon:'trash'}
      ],
      themes, themeIndex: savedThemeIndex(),
      motion: savedMotion(), light: {}, expanded: true, refreshId: 0,
      activity: [], notificationLabels, unread:false,
      detailId:'', detailVersion:'', detailBack:'personal', deliveryRequest:null, dependencyNotice:'',
      taskDate:'', onlyMine:false, localOrder:[], checked:[], batchMode:false, batchActionIndex:0,
      batchActions:[{ id:'withdraw_publication', label:'撤回派发' }, { id:'revoke_acceptance', label:'撤回验收' }],
      projects: [], project: null, tasks: [], reviews: [], members: [], formerMembers: [], memberRejoinNotice: null, progress: null, inviteProject: null,
      deletedProjects: [], deletedTasks: [], purgeJob: null,
      sidebarCollapsed: false, taskPaneOpen: false, taskPaneView: 'detail', taskQuery: '', taskFilterIndex: 0,
      taskFilters: [
        { label: '全部状态', states: [] }, { label: '待审核 / 复核', states: ['pending_review', 'recheck'] },
        { label: '等待前置', states: ['waiting'] }, { label: '处理中', states: ['ready', 'in_progress', 'changes_requested'] },
        { label: '已通过', states: ['approved'] }, { label: '草稿', states: ['draft'] }, { label: '已逾期', states: [] }
      ],
      tab: 'personal', selectedId: '', viewerUid: '', sessionReady: false, projectsReady: false,
      dialog: null, busy: false, pendingLabel: '', failure: '', statusLabels, roleLabels, reviewStates
    }
  },
  computed: {
    taskDialog() { return this.dialog?.kind === 'task' },
    unreadActivityCount() { return this.activity.filter(row => !row.readAt).length },
    messages() { return this.unread ? this.activity.filter(row => !row.readAt) : this.activity },
    myReviews() { return this.reviews.filter(row => row.canReview) },
    defaultProject() { return this.projects.find(item => item.completed !== true) || this.projects[0] },
    published() { return this.tasks.filter(task => task.status !== 'draft') },
    detailBackTitle() { return this.tabs.find(item => item.id === this.detailBack)?.title || '工作台' },
    detailTaskVersion() { return this.tasks.find(task => task.taskId === this.detailId)?.version },
    batchAction() { return this.batchActions[this.batchActionIndex].id },
    manager() { return ['owner','admin'].includes(this.project?.role) },
    actorName() {
      if (!this.viewerUid) return '登录'
      const info = store.userInfo?._id === this.viewerUid ? store.userInfo : {}
      return info.nickname || info.username || this.me?.nickname || '我的账户'
    },
    attention() {
      return [
        {title:'待审核 / 复核', items:this.reviews, index:1},
        {title:'等待前置', items:this.tasks.filter(task => task.status === 'waiting'), trace:true, index:2},
        {title:'已逾期', items:this.overdueTasks, index:6}
      ].filter(group => group.items.length)
    },
    layoutKey() {
      return this.viewerUid && this.project ? JSON.stringify([this.viewerUid, this.project.projectId]) : ''
    },
    progressPercent() {
      return this.progress?.total ? Math.round(this.progress.approved / this.progress.total * 100) : 0
    },
    overdueTasks() { return this.tasks.filter(task => task.overdue) },
    orderedTasks() {
      const rank = new Map(this.localOrder.map((id,index) => [id,index]))
      return [...this.tasks].sort((a,b) => (rank.get(a.taskId) ?? Infinity) - (rank.get(b.taskId) ?? Infinity))
    },
    visibleTasks() {
      const query = this.taskQuery.trim().toLocaleLowerCase()
      const states = this.taskFilters[this.taskFilterIndex].states
      const items = this.orderedTasks.filter(task => (!this.onlyMine || task.assigneeUid === this.viewerUid) &&
        (!this.taskDate || (Number.isFinite(task.dueAt) && dateParts(task.dueAt).date === this.taskDate)) &&
        (this.taskFilterIndex !== 6 || task.overdue) && (!states.length || states.includes(task.status)) &&
        (!query || [task.title, this.names[task.assigneeUid] || '待分配'].some(value => value.toLocaleLowerCase().includes(query))))
      return this.taskDate ? items.sort((a,b) => a.dueAt-b.dueAt) : items
    },
    owner() { return this.project?.role === 'owner' },
    names() { return valuesBy([...this.formerMembers, ...this.members], 'uid', 'nickname') },
    directory() { return memberDirectory([...this.formerMembers, ...this.members]) },
    avatars() { return this.directory.avatars },
    roles() { return Object.fromEntries([...this.formerMembers, ...this.members].map(member => [member.uid, member.role])) },
    me() { return this.members.find(member => member.uid === this.viewerUid) },
    taskNames() { return valuesBy(this.tasks, 'taskId', 'title') },
    selected() { return this.tasks.find(task => task.taskId === this.selectedId) },
    taskOptions() { return this.tasks.filter(task => task.taskId !== this.dialog?.id) },
    memberChoices() { return [{ uid: '', nickname: '暂未分配' }, ...this.members] },
    reviewerChoices() { return this.members.filter(member => member.uid !== this.dialog?.assigneeUid && ['owner', 'admin'].includes(member.role)) },
    restoreMemberChoices() { return [{ uid: '', nickname: '沿用原执行人' }, ...this.members] },
    handoffChoices() { return this.members.filter(member => member.uid !== this.selected?.assigneeUid) },
    personalProject() { return this.project?.workflow?.preset === 'personal' }
  },
  watch: {
    themeIndex(value) { uni.setStorageSync('yx-theme', value); this.syncTheme() },
    motion(value) { uni.setStorageSync('yx-motion', value) },
    tab() { if (!this.busy) this.refreshTab() }
  },
  onShow() {
    // #ifdef H5
    window.addEventListener('keydown', this.shortcut)
    // #endif
    const uid = currentSessionUid()
    if (this.viewerUid && uid !== this.viewerUid) Object.assign(this.$data, this.$options.data())
    this.viewerUid = uid
    this.sessionReady = true
    this.syncTheme()
    this.load()
  },
  onHide() { this.detach() },
  onUnload() { this.detach() },
  onPullDownRefresh() { this.load().finally(() => uni.stopPullDownRefresh()) },
  methods: {
    formatTime,
    syncTheme() {
      // #ifdef H5
      this.$nextTick(() => {
        const root = document.querySelector('.yx-final')
        if (!root) return
        const style = getComputedStyle(root)
        const host = document.documentElement
        host.classList.add('yx-themed')
        for (const name of ['--page', '--paper', '--soft', '--soft-hover', '--accent', '--accent-strong', '--on-accent', '--accent-border', '--accent-line', '--ink', '--muted', '--line', '--tint', '--canvas-float-shadow']) {
          host.style.setProperty(name, style.getPropertyValue(name).trim())
        }
      })
      // #endif
    },
    today() { return dateParts().date },
    memberTodo(uid) {
      return ['waiting','scheduled','ready','in_progress','changes_requested'].reduce((sum,state) => sum+this.memberCount(uid,state),0)
    },
    changePassword() { if (!this.busy) { this.failure = ''; this.dialog = { kind: 'password', title: '修改密码', oldPassword: '', newPassword: '', newPassword2: '' } } },
    async signOut() {
      const uid = this.viewerUid
      if (!uid || this.busy) return
      const confirmed = await this.$refs.confirmation.ask({
        title: '确认退出登录？',
        content: '退出后会返回登录页。',
        confirmText: '退出登录',
        danger: true
      })
      if (!confirmed || this.busy || this.viewerUid !== uid) return
      this.busy = true
      this.pendingLabel = '正在退出登录…'
      try { await mutations.logout() }
      finally { this.busy = false }
    },
    async submitPassword() {
      const dialog = this.dialog
      if (!dialog.oldPassword || !dialog.newPassword) { this.failure = '请填写旧密码和新密码'; return }
      if (dialog.newPassword.length < 6 || dialog.newPassword.length > 20) { this.failure = '新密码需为 6–20 位'; return }
      if (dialog.newPassword !== dialog.newPassword2) { this.failure = '两次输入的新密码不一致'; return }
      this.busy = true
      this.pendingLabel = '正在修改密码…'
      this.failure = ''
      try {
        const uniIdCo = uniCloud.importObject('uni-id-co', { customUI: true })
        const result = await uniIdCo.updatePwd({ oldPassword: dialog.oldPassword, newPassword: dialog.newPassword })
        if (result?.errCode !== undefined && result.errCode !== 0) throw new Error(result.errMsg || result.message || '修改密码失败')
        this.dialog = null
        uni.showToast({ title: '密码已修改，请重新登录', icon: 'none' })
        mutations.clearSession()
        uni.reLaunch({ url: loginUrl })
      } catch (error) {
        this.failure = error.message || '修改密码失败'
      } finally {
        this.busy = false
      }
    },
    showPersonalProjects(focusJoin = false) {
      if (!this.viewerUid) return this.goAccount()
      if (this.busy) return
      this.tab = 'personal'
      this.$nextTick(() => this.$refs.personalDesk?.showProjects(focusJoin))
    },
    showPersonalJoin() { this.showPersonalProjects(true) },
    personalJoined(project) {
      const { alreadyMember, ...item } = project
      if (this.projects.some(row => row.projectId === item.projectId)) {
        this.projects = this.projects.map(row => row.projectId === item.projectId ? { ...row, ...item } : row)
      } else {
        this.projects = [...this.projects, item]
      }
      if (this.project?.projectId === item.projectId) this.project = item
      else if (!this.project) return this.run(() => this.readProject(item.projectId), '正在读取项目…')
    },
    personalLeft(projectId) {
      this.projects = this.projects.filter(item => item.projectId !== projectId)
      if (this.project?.projectId !== projectId) return
      Object.assign(this, { project: null, tasks: [], reviews: [], members: [], formerMembers: [], progress: null, selectedId: '' })
      if (this.defaultProject) return this.run(() => this.readProject(this.defaultProject.projectId), '正在读取项目…')
    },
    leave() {
      const projectId = this.project.projectId
      this.confirmDialog('退出项目',this.project.name,()=>this.run(async () => {
        await callProject('leaveProject',{projectId})
        this.project = null
        this.members = []; this.tasks = []; this.reviews = []
        await this.readProjects()
        if (this.defaultProject) await this.readProject(this.defaultProject.projectId)
        this.tab = 'personal'
      }))
    },
    detach() {
      // #ifdef H5
      window.removeEventListener('keydown', this.shortcut)
      // #endif
    },
    shortcut(event) {
      if (event.defaultPrevented || this.inviteProject || event.target.closest?.('.confirm-scrim')) return
      if (event.key === 'Escape' && this.dialog) { this.close(); return }
      if (this.dialog || !this.project) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        this.focusTaskSearch()
      } else if (event.key.toLowerCase() === 'n' && !event.ctrlKey && !event.metaKey && !event.altKey &&
        this.tab === 'plan' && this.manager && !this.busy &&
        !event.target.closest?.('input,textarea,select,[contenteditable],[role="combobox"]')) {
        this.editTask(null)
      }
    },
    moveLight(event) {
      if (!this.motion || event.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const rect = event.currentTarget.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width
      const y = (event.clientY - rect.top) / rect.height
      this.light = {'--drift-x': (x-.5)*48+'px', '--drift-y': (y-.5)*28+'px', '--light-x': x*100+'%', '--light-y': y*100+'%'}
    },
    ripple(event) {
      // #ifdef H5
      if (!this.motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      const art = document.getElementById('hero-ripples')
      if (!art) return
      const rect = art.parentElement.getBoundingClientRect()
      const ring = document.createElement('i')
      ring.className = 'ripple'
      ring.style.setProperty('--x', (event.detail?.x ?? event.clientX) - rect.left + 'px')
      ring.style.setProperty('--y', (event.detail?.y ?? event.clientY) - rect.top + 'px')
      art.appendChild(ring)
      setTimeout(() => ring.remove(), 1000)
      // #endif
    },
    showGroup(group) {
      this.taskQuery = ''
      this.taskDate = ''; this.onlyMine = false
      this.taskFilterIndex = group.index
      this.tab = group.index === 1 ? 'delivery' : 'plan'
      this.taskPaneOpen = true
      this.taskPaneView = 'list'
    },
    traceTask(item) {
      this.selectedId = item.taskId
      this.tab = 'plan'
      this.$nextTick(() => this.$refs.workGraph?.trace(item))
    },
    refreshTab() {
      if (!this.viewerUid) return
      if (this.tab === 'recycle') return this.loadRecycle()
      if (this.tab === 'activity' && this.project) {
        return this.run(() => this.readProjectActivity(this.project.projectId), '正在读取项目动态…')
      }
    },
    async readProjectActivity(projectId) {
      const notifications = await listAll('listMyNotifications', { projectId })
      this.activity = notifications.filter(item => item.projectId === projectId)
    },
    clearReadActivity() {
      if (this.busy || this.activity.length === this.unreadActivityCount) return
      const projectId = this.project.projectId
      return this.confirmDialog('清空已读', '从我的列表清除本项目的已读通知。未读通知和其他成员的通知会保留。', () => this.run(async () => {
        if (this.project?.projectId !== projectId) return
        const { clearedCount } = await callProject('clearReadNotifications', { projectId })
        this.activity = this.activity.filter(item => !item.readAt)
        await this.readProjectActivity(projectId)
        uni.showToast({ title: '已清空 ' + clearedCount + ' 条通知', icon: 'none' })
      }, '正在清空已读通知…'))
    },
    async readMessage(item) {
      if (!item.readAt) await this.run(async () => { item.readAt = (await callProject('markRead', {notificationId:item.notificationId})).readAt })
      if (item.taskId) this.openTask(item.taskId, item.submissionId)
    },
    inspectTask(id) {
      this.selectedId = id
      this.taskPaneView = 'detail'
      this.taskPaneOpen = true
    },
    focusTaskSearch() {
      if (!this.project || this.dialog || this.busy) return
      if (!this.manager) {
        this.tab = 'personal'
        this.$nextTick(() => this.$refs.personalDesk?.focusSearch())
        return
      }
      this.tab = 'plan'
      this.taskPaneOpen = true
      this.taskPaneView = 'list'
      this.$nextTick(() => {
        // #ifdef H5
        const input = this.$refs.taskSearch
        input?.focus({ preventScroll: true })
        input?.select()
        // #endif
      })
    },
    selectFirstTask(event) {
      if (event.isComposing) return
      if (this.visibleTasks.length) this.$refs.workGraph?.locate(this.visibleTasks[0])
    },
    openTask(id, version = '') {
      if (!id) return
      if (this.tab !== 'detail') this.detailBack = this.tab
      this.detailId = id
      this.detailVersion = version
      this.tab = 'detail'
      // #ifdef H5
      window.scrollTo(0, 0)
      // #endif
    },
    backFromTask() {
      this.tab = this.detailBack
      this.detailId = ''
      this.detailVersion = ''
    },
    navigate(tab) {
      if (tab === 'delivery') this.deliveryRequest = null
      this.tab = tab
    },
    openDelivery(taskId, version = '') {
      if (!taskId) return
      this.deliveryRequest = { taskId, version }
      this.tab = 'delivery'
    },
    openTaskContext(view, task, version) {
      return this.run(async () => {
        if (task.projectId !== this.project?.projectId) await this.readProject(task.projectId)
        const current = this.tasks.find(item => item.taskId === task.taskId)
        if (!current) throw new Error('这项任务已无法查看，请刷新后重试。')
        if (view === 'delivery') return this.openDelivery(current.taskId, version)
        this.tab = 'plan'
        this.inspectTask(current.taskId)
        this.$nextTick(() => this.$refs.workGraph?.locate(current))
      }, '正在打开任务…')
    },
    async manageTask(action, task) {
      if (this.busy) return
      if (task.projectId !== this.project?.projectId) {
        await this.run(() => this.readProject(task.projectId), '正在读取项目…')
        if (this.failure || task.projectId !== this.project?.projectId) return
      }
      const current = this.tasks.find(item => item.taskId === task.taskId)
      if (!this.manager || !current) return
      if (action === 'edit') return this.editTask(current)
      if (action === 'publish') return this.publish(current)
      if (['update_review_basis', 'revoke_acceptance'].includes(action)) return this.openRisk(current, action)
      return this.previewTaskRemoval(current, action)
    },
    updateTaskViews(projectId, refreshPersonal = true) {
      if (refreshPersonal) this.refreshId++
      if (projectId === this.project?.projectId) return this.run(() => this.readProject(projectId))
      if (this.projects.some(item => item.projectId === projectId)) {
        return this.run(async () => {
          const { completed } = await callProject('getProjectProgress', { projectId })
          this.setProjectCompletion(projectId, completed)
        })
      }
    },
    setProjectCompletion(projectId, completed) {
      if (typeof completed !== 'boolean') return
      const item = this.projects.find(row => row.projectId === projectId)
      if (item) item.completed = completed
    },
    memberCount(uid, status) { return this.progress?.byAssignee?.find(item => item.uid === uid)?.counts?.[status] || 0 },
    async run(work, pendingLabel = '正在处理…') {
      if (this.busy) return
      this.busy = true
      this.pendingLabel = pendingLabel
      this.failure = ''
      try { await work() } catch (error) {
        if (isSessionError(error)) {
          mutations.clearSession()
          Object.assign(this.$data, this.$options.data(), { sessionReady: true, failure: '登录已过期，请重新登录。' })
          return
        }
        const conflicts = error.data?.tasks?.map(task => task.title).join('、')
        this.failure = conflicts ? error.message + '：' + conflicts : formatDependencyError(error, this.taskNames)
      } finally { this.busy = false }
    },
    async readProjects() { this.projects = await listAll('listMyProjects') },
    load() {
      if (!this.viewerUid) { this.project = null; this.selectedId = ''; this.failure = ''; return Promise.resolve() }
      return this.run(async () => {
        await this.readProjects()
        const next = this.projects.find(item => item.projectId === this.project?.projectId) || this.defaultProject
        if (next) await this.readProject(next.projectId)
        else { this.project = null; this.selectedId = ''; this.tasks = []; this.members = []; this.reviews = [] }
        this.projectsReady = true
      }, '正在读取项目…').then(() => {
        if (this.project) this.refreshId++
        return this.refreshTab()
      })
    },
    goAccount() {
      if (!this.viewerUid) return uni.navigateTo({ url: loginUrl })
      this.tab = 'account'
    },
    toggleProjectList() {
      // #ifdef H5
      if (matchMedia('(max-width:760px)').matches) {
        return this.showPersonalProjects()
      }
      // #endif
      if (this.sidebarCollapsed) {
        this.sidebarCollapsed = false
        this.expanded = true
        return
      }
      this.expanded = !this.expanded
    },
    switchProject(projectId, view = 'overview') {
      return this.run(async () => {
        this.dialog = null
        await this.readProject(projectId)
        this.tab = view
        this.taskPaneOpen = false
        this.taskQuery = ''
        this.taskFilterIndex = 0
        this.deliveryRequest = null
        this.dependencyNotice = ''
      }, '正在切换项目…')
    },
    async readProject(projectId) {
      const project = await callProject('getProject', { projectId })
      const manager = ['owner','admin'].includes(project.role)
      const changed = this.project?.projectId !== projectId
      if (changed) {
        this.taskDate = ''; this.onlyMine = false
        this.checked = []; this.batchMode = false; this.batchActionIndex = 0
        this.activity = []; this.unread = false
      }
      const query = { projectId }
      const [members, tasks, reviews, progress] = await Promise.all([
        listAll('listMembers', query), listAll('listProjectTasks', { ...query, includeDrafts: manager }),
        manager ? listAll('listPendingReviews', query) : [], callProject('getProjectProgress', query)
      ])
      Object.assign(this, { project, members, tasks, reviews, progress, formerMembers: [], memberRejoinNotice: null })
      this.setProjectCompletion(projectId, progress.completed)
      const prior = uni.getStorageSync('yx-order:' + this.layoutKey)
      const order = Array.isArray(prior) ? prior.filter(id => tasks.some(task => task.taskId === id)) : []
      this.localOrder = [...order, ...tasks.map(task => task.taskId).filter(id => !order.includes(id))]
      this.checked = this.checked.filter(id => tasks.some(task => task.taskId === id && this.withdrawable(task)))
      this.selectedId = tasks.some(task => task.taskId === this.selectedId) ? this.selectedId : tasks[0]?.taskId || ''
      if (project.role === 'owner') {
        try { this.formerMembers = (await listAll('listMemberHistory', query)).filter(item => item.status !== 'active') }
        catch (error) { this.failure = '成员历史：' + error.message }
      }
    },
    selectProjectMode(mode) {
      this.dialog.mode = mode
      this.dialog.workflow = mode === 'custom' ? this.dialog.customWorkflow : workflowSettings({ preset: mode })
    },
    updateProjectDraft(fields) {
      if (!this.dialog.id && this.dialog.mode === 'custom' && fields.workflow) this.dialog.customWorkflow = fields.workflow
      Object.assign(this.dialog, fields)
    },
    editProject(editing) {
      if (this.busy || (editing && !this.project)) return
      this.failure = ''
      const item = editing ? this.project : null
      const initial = workflowSettings(item?.workflow)
      // #ifdef H5
      this.dialogOpener = document.activeElement
      // #endif
      this.dialog = { kind: 'project', title: item ? '项目设置' : '新建项目', id: item?.projectId,
        name: item?.name || '', goal: item?.goal || '', dueAt: item?.dueAt ? formatTime(item.dueAt) : '',
        policy: item?.recheckPolicy || 'preserve', workflow: initial, mode: workflowMode(initial).id,
        step: item ? 'form' : 'mode', section: 'info', savedNotice: '', requestId: requestId(),
        customWorkflow: workflowSettings() }
      this.focusDialog()
    },
    focusDialog(selector) {
      // #ifdef H5
      this.$nextTick(() => {
        const panel = this.$refs.dialogPanel?.$el || this.$refs.dialogPanel
        const input = selector && panel?.querySelector(selector)
        const target = input || panel
        target?.focus()
      })
      // #endif
    },
    trapDialogFocus(event) {
      if (this.dialog?.kind !== 'project' && !this.taskDialog) return
      const controls = [...event.currentTarget.querySelectorAll('button:not([disabled]),uni-button:not([disabled]),input:not([disabled]),textarea:not([disabled]),[role=combobox]:not([disabled])')].filter(el => el.tabIndex >= 0 && el.getClientRects().length)
      if (!controls.length) { event.preventDefault(); return }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (event.target === first || event.target === event.currentTarget)) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && event.target === last) { event.preventDefault(); first.focus() }
    },
    advanceProjectSetup() {
      this.dialog.step = 'form'
      this.focusDialog('#project-form-name')
    },
    returnToProjectModes() {
      this.failure = ''
      this.dialog.step = 'mode'
      this.focusDialog()
    },
    close() {
      if (this.busy) return
      const opener = (this.dialog?.kind === 'project' || this.taskDialog) && this.dialogOpener
      this.dialog = null
      this.failure = ''
      if (opener) this.$nextTick(() => { if (opener.isConnected) opener.focus() })
    },
    projectFormFields(dialog) {
      const name = dialog.name.trim()
      const goal = dialog.goal.trim()
      if (!name || !goal) throw new Error('请填写项目名称与目标')
      return { name, goal, dueAt: fieldTime(dialog.dueAt, dialog.id ? this.project.dueAt : null) }
    },
    saveProject(section) {
      const dialog = this.dialog
      if (dialog?.kind !== 'project' || dialog.step !== 'form') return
      if (dialog.id && (!this.owner || this.project?.projectId !== dialog.id)) return
      return this.run(async () => {
        if (!dialog.id) {
          const fields = this.projectFormFields(dialog)
          const fingerprint = JSON.stringify({ ...fields, workflow: dialog.workflow })
          if (dialog.lastPayload && dialog.lastPayload !== fingerprint) dialog.requestId = requestId()
          dialog.lastPayload = fingerprint
          const project = await callProject('createProject', { ...fields, requestId: dialog.requestId, workflow: dialog.workflow })
          this.dialog = null
          await this.readProjects()
          await this.readProject(project.projectId)
          this.tab = 'overview'
          return
        }
        dialog.savedNotice = ''
        if (section === 'workflow') await this.saveWorkflow(dialog.id, dialog.workflow)
        else if (section === 'policy') await callProject('setRecheckPolicy', { projectId: dialog.id, recheckPolicy: dialog.policy })
        else await callProject('updateProject', { ...this.projectFormFields(dialog), projectId: dialog.id })
        await this.readProjects()
        await this.readProject(dialog.id)
        if (this.dialog === dialog) dialog.savedNotice = '本页设置已保存。'
      })
    },
    async saveWorkflow(projectId, workflow) {
      const preview = await callProject('previewProjectWorkflow', { projectId, workflow })
      await callProject('setProjectWorkflow', { projectId, workflow, revision: preview.revision, confirmation: preview.confirmation })
    },
    editTask(task, needsPublishDeadline = false) {
      if (task?.status === 'approved') return
      this.failure = ''
      // #ifdef H5
      this.dialogOpener = document.activeElement
      // #endif
      const title = task ? (task.status === 'draft' ? '编辑草稿' : '编辑任务') : '新建任务'
      this.dialog = {
        kind: 'task', title, id: task?.taskId, name: task?.title || '',
        status: task?.status, version: task?.version, plan: !task || editablePlan.includes(task.status), canExtend: ['in_progress', 'changes_requested'].includes(task?.status),
        needsPublishDeadline,
        dueAt: task?.dueAt ? formatTime(task.dueAt) : '',
        plannedStartAt: task?.plannedStartAt ? formatTime(task.plannedStartAt) : '',
        assigneeUid: task?.assigneeUid || (this.personalProject ? this.viewerUid : ''),
        modes: {
          startMode: task?.startMode ?? workflowSettings(this.project?.workflow).startMode,
          reviewMode: task?.reviewMode ?? workflowSettings(this.project?.workflow).reviewMode
        },
        deliverable: task?.deliverable || '', acceptanceCriteria: task?.acceptanceCriteria || '',
        reviewerUids: [...(task?.reviewerUids || (task?.reviewerUid ? [task.reviewerUid] : []))],
        requireDeliveryMaterials: task?.requireDeliveryMaterials !== false,
        requestId: requestId()
      }
      this.focusDialog(needsPublishDeadline ? '#task-due-time' : '#new-task-title')
    },
    pickAssignee(index) {
      this.dialog.assigneeUid = this.memberChoices[index].uid
      this.dialog.reviewerUids = this.dialog.reviewerUids.filter(uid => uid !== this.dialog.assigneeUid)
    },
    saveTask(draft) {
      return this.run(async () => {
        const d = this.dialog
        const previous = this.tasks.find(task => task.taskId === d.id)
        const fields = { ...d.modes }
        if (d.modes.reviewMode === 'manual') fields.reviewerUids = d.reviewerUids
        const stillDraft = draft || d.status === 'draft'
        if (d.plan) {
          const plan = {
            assigneeUid: d.assigneeUid || null, dueAt: fieldTime(d.dueAt, previous?.dueAt),
            plannedStartAt: fieldTime(d.plannedStartAt, previous?.plannedStartAt),
            deliverable: d.deliverable.trim(), acceptanceCriteria: d.acceptanceCriteria.trim(),
            requireDeliveryMaterials: d.requireDeliveryMaterials
          }
          if (!stillDraft) {
            const required = [[plan.assigneeUid, '执行人'], [plan.dueAt, '截止时间'],
              [plan.deliverable, '交付物'], [plan.acceptanceCriteria, '验收要求']]
            const missing = required.filter(([value]) => !value).map(([, label]) => label)
            if (missing.length) throw new Error('发布前请填写' + missing.join('、'))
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
          task = await callProject('createTask', { projectId: this.project.projectId, requestId: d.requestId, draft, prerequisiteIds: [], ...fields })
        }
        this.selectedId = task.taskId
        this.dialog = null
        await this.readProject(this.project.projectId)
        if (!d.id) {
          this.tab = 'plan'
          this.$nextTick(() => this.$refs.workGraph?.locate(task))
        }
      })
    },
    publish(task) {
      if (this.busy || task.status !== 'draft') return
      if (task.dueAt == null) return this.editTask(task, true)
      this.confirmDialog('发布任务', task.title, () => this.run(async () => {
        await callProject('publishTask', { taskId: task.taskId, version: task.version })
        await this.readProject(this.project.projectId)
      }))
    },
    connect(from, to, kind) {
      return kind === 'reference' ? this.changeReference(from, to, true) : this.changeDependencies(from, to, true)
    },
    disconnect(from, to, kind) {
      return kind === 'reference' ? this.changeReference(from, to, false) : this.changeDependencies(from, to, false)
    },
    changeReference(fromTaskId, toTaskId, present) {
      if (this.busy || !this.manager) return
      this.dependencyNotice = ''
      const projectId = this.project.projectId
      return this.run(async () => {
        let reference
        try {
          reference = await callProject('setTaskReference', { fromTaskId, toTaskId, present })
        } catch (error) {
          this.dependencyNotice = '关联标记保存失败：' + formatDependencyError(error, this.taskNames)
          if (['REFERENCE_TARGET_CHANGED', 'REFERENCE_EXISTS_AS_DEPENDENCY', 'GRAPH_CYCLE', 'NOT_FOUND'].includes(error.code)) {
            try { await this.readProject(projectId) } catch (_) { /* Preserve the cloud operation reason. */ }
          }
          return
        }
        this.tasks = this.tasks.map(task => task.taskId === reference.taskId ? { ...task, referenceFromIds: reference.referenceFromIds } : task)
        try { await this.readProject(projectId) } catch (_) {
          this.dependencyNotice = '关联标记已保存，项目列表读取失败时可稍后刷新。'
        }
      })
    },
    changeDependencies(from, to, adding) {
      if (this.busy || !this.manager) return
      this.failure = ''
      this.dependencyNotice = ''
      const item = this.tasks.find(task => task.taskId === to)
      if (!item || from === to) { this.failure = '任务不能依赖自身'; return }
      const old = item.prerequisiteIds || []
      if (adding && old.includes(from)) { this.failure = '这条依赖已经存在'; return }
      const prerequisiteIds = adding ? [...old, from] : old.filter(id => id !== from)
      if (reviewStates.includes(item.status)) {
        this.openRisk(item, 'update_review_basis', { from, adding, prerequisiteIds })
        return
      }
      return this.run(async () => {
        const projectId = this.project.projectId
        try {
          await callProject('updateTaskPlan', { taskId: to, version: item.version, changes: { prerequisiteIds } })
          await this.readProject(projectId)
        } catch (error) {
          this.dependencyNotice = formatDependencyError(error, this.taskNames)
          if (['VERSION_CONFLICT', 'TASK_LOCKED', 'DEPENDENCY_CYCLE', 'GRAPH_CYCLE'].includes(error.code)) {
            try { await this.readProject(projectId) } catch (_) { /* Preserve the cloud operation's reason. */ }
          }
        }
      })
    },
    openRisk(task, action, link, batch = null) {
      this.failure = ''
      const title = link ? (link.adding ? '新增前置任务' : '移除前置任务')
        : (action === 'revoke_acceptance' ? '撤回验收' : '调整验收依据')
      const prerequisiteIds = link?.prerequisiteIds ?? [...(task.prerequisiteIds || [])]
      this.dialog = { kind: 'risk', title, id: task.taskId,
        action, batch, reason: batch?.reason || '', deliverable: task.deliverable, acceptanceCriteria: task.acceptanceCriteria,
        prerequisiteIds, link, reasonRevealed: false, reviewNotice: '',
        graphChange: link ? (this.taskNames[link.from] || link.from) + ' → ' + task.title : '',
        preview: null }
    },
    updateReviewFields(fields) {
      Object.assign(this.dialog, fields, { preview: null, reviewNotice: '' })
    },
    riskPayload(d) {
      const payload = { taskId: d.id, action: d.action }
      if (d.link) payload.prerequisiteChange = { fromTaskId: d.link.from, present: d.link.adding }
      else if (d.action === 'update_review_basis') payload.changes = {
        deliverable: d.deliverable.trim(), acceptanceCriteria: d.acceptanceCriteria.trim(), prerequisiteIds: d.prerequisiteIds
      }
      return payload
    },
    async loadRiskPreview(dialog) {
      try {
        const preview = await callProject('previewReviewChange', this.riskPayload(dialog))
        const prerequisites = dialog.link && preview.details?.find(item => item.field === 'prerequisiteIds')
        if (prerequisites) dialog.prerequisiteIds = prerequisites.to
        if (preview.canConfirm) dialog.reasonRevealed = true
        dialog.preview = preview
        return true
      } catch (error) {
        dialog.preview = null
        if (!dialog.link || error.code !== 'NO_CHANGES') throw error
        await this.readProject(this.project.projectId)
        this.dialog = null
        uni.showToast({ title: error.message, icon: 'none' })
        return false
      }
    },
    previewRisk() {
      const dialog = this.dialog
      return this.run(async () => {
        dialog.reviewNotice = ''
        await this.loadRiskPreview(dialog)
      }, '正在预览影响…')
    },
    confirmRisk() {
      const dialog = this.dialog
      if (!dialog?.preview?.canConfirm || !dialog.reason.trim()) return
      return this.run(async () => {
        const { preview: { revision, confirmation }, batch } = dialog
        const reason = dialog.reason.trim()
        const projectId = this.project.projectId
        dialog.reviewNotice = ''
        try {
          await callProject('confirmReviewChange', { ...this.riskPayload(dialog), revision, confirmation, reason })
        } catch (error) {
          if (error.code !== 'RECHECK_PREVIEW_STALE') throw error
          if (!dialog.link && dialog.action !== 'revoke_acceptance') {
            dialog.preview = null
            throw error
          }
          dialog.reviewNotice = '正在按最新项目数据重新预览…'
          try {
            if (await this.loadRiskPreview(dialog)) dialog.reviewNotice = '影响预览已更新，请核对后再确认。'
          } catch (previewError) {
            dialog.reviewNotice = ''
            throw previewError
          }
          return
        }
        this.dialog = null
        if (dialog.link) {
          this.tasks = this.tasks.map(task => task.taskId === dialog.id ? { ...task, prerequisiteIds: dialog.prerequisiteIds } : task)
        }
        try { await this.readProject(projectId) }
        catch (error) {
          if (!dialog.link || isSessionError(error)) throw error
          this.dependencyNotice = '前置关系已保存，项目列表刷新失败，可重新打开项目查看。'
        }
        if (batch) this.nextAcceptanceWithdrawal(batch.remaining, batch.total, reason)
      })
    },
    nextAcceptanceWithdrawal(ids, total, reason = '') {
      const index = ids.findIndex(id => this.tasks.some(task => task.taskId === id && task.status === 'approved'))
      if (index < 0) {
        if (!this.checked.length) this.batchMode = false
        if (ids.length) uni.showToast({ title: '剩余任务已变更，无法撤回验收', icon: 'none' })
        return
      }
      const task = this.tasks.find(row => row.taskId === ids[index])
      this.openRisk(task, 'revoke_acceptance', undefined, {
        index: total - ids.length + index + 1, total, reason, remaining: ids.slice(index + 1)
      })
    },
    async confirmDialog(title, content, apply) {
      if (await this.$refs.confirmation.ask({ title, content })) return apply()
    },
    newInvite(project) {
      if (this.busy || project?.role !== 'owner' || project.workflow?.preset === 'personal') return
      this.inviteProject = project
    },
    syncInvitedProject(projectId) {
      return this.run(async () => {
        const project = await callProject('getProject', { projectId })
        this.projects = this.projects.map(item => item.projectId === projectId ? { ...item, ...project } : item)
        if (this.project?.projectId === projectId) this.project = project
        if (project.role !== 'owner' && this.inviteProject?.projectId === projectId) this.inviteProject = null
      }, '正在更新项目信息…')
    },
    callMember(method, member, data = {}) {
      return this.run(async () => {
        const projectId = this.project.projectId
        await callProject(method, { projectId, uid: member.uid, ...data })
        await this.readProjects()
        if (this.projects.some(item => item.projectId === projectId)) await this.readProject(projectId)
        else if (this.defaultProject) await this.readProject(this.defaultProject.projectId)
        else { this.project = null; this.selectedId = '' }
      })
    },
    setMemberRejoin(member, allowed) {
      if (!this.owner || member.status !== 'removed') return
      return this.run(async () => {
        const projectId = this.project.projectId
        this.memberRejoinNotice = null
        let result
        try { result = await callProject('allowMemberRejoin', { projectId, uid: member.uid, allowed }) }
        catch (error) {
          if (error.code === 'MEMBER_NOT_REMOVED') {
            try { await this.readProject(projectId) } catch (_) { /* Keep the original conflict message. */ }
          }
          throw error
        }
        this.formerMembers = this.formerMembers.map(item => item.uid === result.uid ? { ...item, rejoinAllowed: result.rejoinAllowed } : item)
        const name = '「' + member.nickname + '」'
        this.memberRejoinNotice = {
          uid: result.uid, allowed: result.rejoinAllowed,
          text: result.rejoinAllowed ? '已允许' + name + '凭有效邀请码重新加入。' : '已撤销' + name + '的重新加入许可。'
        }
      }, '正在更新重新加入权限…')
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
    loadRecycle() { return this.run(() => this.readRecycle(), '正在读取最近删除…') },
    async readRecycle() {
      const [projects, tasks] = await Promise.all([
        listAll('listDeletedProjects'),
        this.manager ? listAll('listDeletedTasks', { projectId: this.project.projectId }) : Promise.resolve([])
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
    openRestoreTask(item) {
      const ids = item.detachedSuccessorIds || []
      const reconnectOptions = this.tasks.filter(task => ids.includes(task.taskId) && this.editableRestoreSuccessor(task, item))
      this.failure = ''
      this.dialog = { kind: 'restore-task', title: '恢复任务 · ' + item.title, item, reconnectOptions,
        reconnect: [], missingLinks: ids.length - reconnectOptions.length, assigneeUid: '', dueAt: '',
        adjustable: !['draft', 'approved'].includes(item.status) }
    },
    editableRestoreSuccessor(task, deletedTask) {
      return editablePlan.includes(task.status) && (deletedTask.status !== 'draft' || task.status === 'draft')
    },
    restoreTask() {
      return this.run(async () => {
        const { item, reconnect, assigneeUid, dueAt } = this.dialog
        const input = { taskId: item.taskId, version: item.version, reconnectSuccessorIds: reconnect }
        if (assigneeUid) input.assigneeUid = assigneeUid
        if (dueAt.trim()) input.dueAt = fieldTime(dueAt)
        try { await callProject('restoreTask', input) }
        catch (error) {
          const deleted = valuesBy(this.deletedTasks, 'taskId', 'title')
          if (Array.isArray(error.data?.cycle)) throw new Error(formatDependencyError(error, { ...deleted, ...this.taskNames }))
          const taskIds = error.data?.taskIds || (error.data?.taskId ? [error.data.taskId] : [])
          if (!taskIds.length) throw error
          throw new Error(error.message + '：' + taskIds.map(id => this.taskNames[id] || deleted[id] || id).join('、'))
        }
        this.dialog = null
        await this.readRecycle()
        await this.readProject(this.project.projectId)
        uni.showToast({ title: '任务已恢复', icon: 'success' })
      })
    },
    purgeDue(item) { return Number.isFinite(item.restoreUntil) && item.restoreUntil <= Date.now() },
    async confirmPurge(kind, item) {
      const confirmed = await this.$refs.confirmation.ask({
        title: '永久删除',
        content: '「' + (item.name || item.title) + '」的成果与关联附件将由云端永久清理。',
        confirmText: '继续', danger: true
      })
      if (!confirmed) return
      const final = await this.$refs.confirmation.ask({
        title: '确认永久删除', content: '清理后无法恢复，请再次确认。', confirmText: '永久删除', danger: true
      })
      if (final) return kind === 'project' ? this.purgeProject(item) : this.purgeTask(item)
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
    moveTask(index, offset) {
      const order = this.localOrder.slice()
      const a = order.indexOf(this.visibleTasks[index].taskId)
      const b = order.indexOf(this.visibleTasks[index+offset].taskId)
      if (a < 0 || b < 0) return
      ;[order[a],order[b]] = [order[b],order[a]]
      try {
        uni.setStorageSync('yx-order:' + this.layoutKey,order)
        this.localOrder = order
      } catch { this.failure = '本机任务排序保存失败' }
    },
    withdrawable(task) {
      return this.batchAction === 'revoke_acceptance' ? task.status === 'approved' : ['ready','scheduled','waiting'].includes(task.status)
    },
    toggleCheck(id) {
      this.checked = this.checked.includes(id) ? this.checked.filter(value => value !== id) : [...this.checked,id]
    },
    async withdrawChecked() {
      if (this.batchAction === 'revoke_acceptance') {
        return this.nextAcceptanceWithdrawal(this.checked, this.checked.length)
      }
      const projectId = this.project.projectId
      for (const id of [...this.checked]) {
        const task = this.tasks.find(row => row.taskId === id)
        if (!task || !this.manager || this.project.projectId !== projectId || !this.withdrawable(task)) break
        await this.previewTaskRemoval(task,'withdraw_publication')
        if (this.failure || this.checked.includes(id)) break
      }
      if (!this.checked.length) this.batchMode = false
    },
    previewTaskRemoval(task, action) {
      return this.run(async () => {
        const preview = await callProject('previewTaskRemoval', { taskId: task.taskId, action })
        if (preview.taskLocked || !preview.canConfirm) {
          const blocked = (preview.blockingTasks || []).map(item => item.title).join('、')
          this.failure = '无法执行：' + (blocked || '存在已锁定或待处理的后续任务')
          return
        }
        const ok = await this.$refs.confirmation.ask({
          title: (action === 'delete' ? '删除任务 · ' : '撤回派发 · ') + task.title,
          content: (action === 'delete' ? '删除后任务进入最近删除，历史保留。' : '撤回派发后任务退回草稿。') +
            (preview.successors?.length ? '\n将断开以下后续任务的依赖，可能触发自动开工：' + preview.successors.map(row => row.title).join('、') : ''),
          confirmText: action === 'delete' ? '删除任务' : '撤回派发', danger: action === 'delete'
        })
        if (!ok) return
        const method = action === 'delete' ? 'deleteTask' : 'withdrawTaskPublication'
        await callProject(method, { taskId: task.taskId, version: preview.version, revision: preview.revision, confirmation: preview.confirmation })
        this.selectedId = ''
        await this.readProject(this.project.projectId)
        if (action === 'delete' && this.tab === 'detail' && this.detailId === task.taskId) {
          this.$refs.personalDesk?.forgetTask(task.taskId)
          this.refreshId++
          this.backFromTask()
        }
      })
    },
    async deleteProject() {
      if (!this.owner || this.busy) return
      const project = this.project
      const confirmed = await this.$refs.confirmation.ask({
        title: '删除项目',
        content: '「' + project.name + '」会进入最近删除，30 天内可恢复。',
        confirmText: '删除项目', danger: true
      })
      if (!confirmed || project.projectId !== this.project?.projectId) return
      return this.run(async () => {
        await callProject('deleteProject', { projectId: project.projectId, revision: project.revision })
        this.dialog = null
        this.project = null
        this.selectedId = ''
        this.tasks = []; this.members = []; this.reviews = []
        await this.readProjects()
        if (this.defaultProject) await this.readProject(this.defaultProject.projectId)
        this.tab = 'personal'
      })
    }
  }
}
</script>

<style scoped>
.between,.toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.between{justify-content:space-between}
.heading{display:block;font-size:27px;font-weight:760;line-height:1.22;letter-spacing:-.02em;overflow-wrap:anywhere;color:var(--ink)}
.muted,.hint{display:block;color:var(--muted);line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere}
.muted{margin-top:5px}.hint{font-size:12px;margin:4px 0}
.metric{font-size:12px;color:var(--muted);padding-inline:5px;white-space:nowrap}
.metric text{font-size:20px;font-weight:740;color:var(--accent-strong)}
.panel{background:var(--paper);border:1px solid var(--line);border-radius:12px;box-shadow:0 2px 9px #24382c0a}
.panel{padding:18px}
.empty :is(.wb-control,.primary){margin-top:12px}
.section-title{font-size:15px;font-weight:740;overflow-wrap:anywhere;color:var(--ink)}
.task-name{display:block;font-size:13px;font-weight:700;overflow-wrap:anywhere}
.badge{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;padding:1px 5px;border-radius:4px;background:var(--state-neutral-bg);color:var(--state-neutral-ink);font-size:11px;font-weight:680}
.badge::before{content:"";width:4px;height:4px;border-radius:50%;background:currentColor}
.record{border:1px solid var(--line);border-radius:8px;padding:13px;margin-top:9px;background:var(--raised)}
.record .toolbar{margin-top:6px}
.scrim{position:fixed;inset:0;z-index:30;display:grid;place-items:center;padding:12px;background:#233e3457}
.dialog{width:min(530px,100%);max-height:90vh;overflow:auto;padding:20px;background:linear-gradient(180deg,var(--paper),var(--soft));border:1px solid var(--accent-border);box-shadow:0 16px 75px var(--canvas-float-shadow),0 0 0 3px var(--tint);border-radius:14px;box-sizing:border-box}
.dialog:focus{outline:none}
.dialog .section-title{font-size:19px}
.dialog.task-form-dialog{width:min(820px,100%);padding:clamp(14px,2.3vw,24px)}
.dialog .review-link{margin-top:9px;font-weight:650;overflow-wrap:anywhere}
.dialog.project-mode-dialog{
  width:min(1120px,100%);padding:clamp(18px,2.8vw,36px);border-radius:20px;
  background:radial-gradient(ellipse at 2% 0%,var(--glow),transparent 47%),
    radial-gradient(ellipse at 98% 100%,var(--tint),transparent 55%),linear-gradient(155deg,var(--paper),var(--raised));
  animation:project-mode-in .22s ease-out
}
.project-mode-dialog > .between{align-items:flex-start;gap:12px}
.mode-heading{display:flex;align-items:center;gap:clamp(9px,1.3vw,18px);min-width:0}
.mode-heading .section-title{display:block;font-size:clamp(23px,2.3vw,30px);line-height:1.25}
.mode-spark{font-size:clamp(26px,3.2vw,44px);line-height:1;color:var(--accent);text-shadow:0 0 18px var(--glow)}
.mode-intro{display:block;margin-top:6px;color:var(--muted);font-size:15px;line-height:1.55}
.dialog-actions.mode-actions{gap:10px;margin-top:27px;padding-top:20px;border-top:1px solid var(--accent-border)}
.mode-actions .primary{display:inline-flex;align-items:center;justify-content:center;min-width:115px;min-height:42px;border-radius:9px}
.mode-actions .wb-control{min-width:76px;min-height:42px}
@keyframes project-mode-in{from{opacity:0;transform:translateY(7px) scale(.985)}to{opacity:1;transform:none}}
@media(prefers-reduced-motion:reduce){.dialog.project-mode-dialog{animation:none}}
.dialog-actions{justify-content:flex-end;margin-top:13px}
.label{display:block;margin:8px 0 4px;font-size:12px;color:var(--muted);font-weight:600}
.error{white-space:pre-wrap;overflow-wrap:anywhere;color:var(--danger);background:var(--danger-bg);border:1px solid var(--danger-line);border-radius:5px;padding:7px 8px;margin:8px 0}
/* 头像与协作视觉 */
.mast-user{display:flex;align-items:center;gap:8px;color:var(--ink);font-size:12px;font-weight:600;cursor:pointer}
.mast-user-name{max-width:130px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fact-person{display:flex;align-items:center;gap:6px;min-width:0;flex-wrap:wrap}
.fact-person text{overflow-wrap:anywhere}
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

</style>
