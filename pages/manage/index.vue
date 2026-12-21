<template>
  <view class="yx-final" :data-theme="themes[themeIndex].id" :class="{'motion-paused': !motion}">
  <view class="desktop-shell" :class="{'rail-collapsed':sidebarCollapsed}">
  <aside class="app-sidebar" id="app-sidebar" aria-label="侧栏">
    <div class="sidebar-head">
      <button class="rail-toggle" id="sidebar-toggle" type="button" :aria-expanded="!sidebarCollapsed" @click="sidebarCollapsed = !sidebarCollapsed" aria-controls="sidebar-content" title="切换侧栏" aria-label="切换侧栏"><i class="icon icon-panel" aria-hidden="true"></i></button>
      <span class="sidebar-wordmark"><i class="brand-mark" aria-hidden="true"></i><span>研序<small>项目协作</small></span></span>
    </div>
    <div class="sidebar-content" id="sidebar-content">
      <div class="sidebar-actions">
        <button id="new-project" :disabled="busy" @click="viewerUid ? editProject(false) : goAccount()" class="side-item side-create" type="button" title="新建项目" aria-label="新建项目"><i class="icon icon-plus" aria-hidden="true"></i><span>新建项目</span></button>
        <button id="find-task" :disabled="!project" @click="focusTaskSearch" class="side-item" type="button" title="查找任务" aria-label="查找任务"><i class="icon icon-search" aria-hidden="true"></i><span>查找任务</span><kbd>Ctrl K</kbd></button>
      </div>

      <nav class="side-nav" aria-label="工作台导航">
        <template v-for="item in tabs.filter(t => !t.extra)" :key="item.id">
          <h2 v-if="item.id === 'overview'">项目工作</h2>
          <h2 v-if="item.id === 'activity'">管理记录</h2>
          <button class="side-item" :disabled="busy" :class="{selected:tab === item.id}" :title="item.title" :aria-label="item.title" :aria-current="tab === item.id ? 'page' : 'false'" @click="tab = item.id">
            <i class="icon" :class="'icon-' + item.icon"></i><span>{{ item.id === 'delivery' && !manager ? '成果记录' : item.title }}</span>
            <b id="sidebar-review-count" v-if="item.id === 'delivery' && myReviews.length">{{ myReviews.length }}</b>
          </button>
        </template>
      </nav>
      <div class="sidebar-projects">
        <button class="side-item projects-heading" title="切换项目" :aria-expanded="expanded" @click="toggleProjectList">
          <i class="icon icon-project"></i><span>切换项目</span><strong>⌄</strong>
        </button>
        <div v-if="expanded" class="project-list">
          <button v-for="item in projects" :key="item.projectId" :title="item.name" :aria-current="tab !== 'personal' && project?.projectId === item.projectId ? 'true' : 'false'" :disabled="busy" @click="switchProject(item.projectId)">
            <span>{{ item.name }}</span><small>{{ roleLabels[item.role] }}</small>
          </button>
          <p v-if="!projects.length" class="muted small">暂无项目</p>
        </div>
      </div>
    </div>
    <div class="account">
      <button class="sidebar-foot" type="button" :aria-label="viewerUid ? '我的账户' : '登录'" :aria-current="tab === 'account' ? 'page' : null" @click="goAccount">
        <span class="avatar">{{ actorName[0] }}</span>
        <div><strong>{{ actorName }}</strong><span>{{ viewerUid ? '我的账户' : '点击登录' }}</span></div>
      </button>
      <div v-if="viewerUid" class="account-pop" role="menu">
        <button class="account-item" role="menuitem" :disabled="busy" @click="join">加入项目</button>
        <button class="account-item" role="menuitem" :disabled="busy" @click="changePassword">修改密码</button>
        <button class="account-item" role="menuitem" :disabled="busy" @click="signOut">退出登录</button>
      </div>
    </div>
  </aside>
  <main class="workspace-main">
    <header class="workspace-header">
      <div class="workspace-location"><span>工作台</span><span>/</span><strong>{{ tabs.find(item => item.id === tab)?.title }}</strong>
        <span v-if="project && !['personal','recycle','projects','account','detail'].includes(tab)" class="role-label">{{ roleLabels[project.role] }}</span>
      </div>
      <div class="workspace-actions">
        <label class="theme-picker"><i></i>
          <picker :range="themes" range-key="name" :value="themeIndex" @change="themeIndex = Number($event.detail.value)">{{ themes[themeIndex].name }} ⌄</picker>
        </label>
        <button v-if="tab === 'overview'" class="secondary motion-toggle" :aria-pressed="motion" @click="motion = !motion"><i>≋</i> 背景动效</button>
        <button v-if="project && ['overview','plan','delivery'].includes(tab)" class="secondary" @click="tab = 'members'">项目成员</button>
        <button v-if="owner && !['personal','projects','recycle','account','detail'].includes(tab)" class="secondary" :disabled="busy" @click="editProject(true)">项目设置</button>
      </div>
    </header>
        <view v-if="failure && !dialog" class="error" role="alert">{{ failure }}</view>
        <view v-if="busy && !project && tab !== 'recycle'" class="panel empty">正在读取项目…</view>
        <view v-else-if="!viewerUid" class="panel empty">
          <text class="heading">尚未登录</text>
          <text class="muted">请点击左下角头像登录，登录后即可管理项目。</text>
          <button class="plain primary" @click="goAccount">去登录</button>
        </view>
        <personal-desk v-else-if="tab === 'personal'" :key="refreshId" :projects="projects" :actor="actorName" :uid="viewerUid"
          @join="join" @open="openTask" @project="switchProject" @preferences="goAccount" />
        <section v-else-if="tab === 'account'" class="account-view">
          <div class="personal-heading"><div><h1>我的账户</h1><p class="muted">{{ actorName }}</p></div></div>
          <section class="single-panel account-settings">
            <div class="panel-heading"><h2>新项目默认工作流</h2></div>
            <p class="muted small">创建新项目时预填，可在各项目中单独调整。</p>
            <label class="label">工作流预设</label>
            <picker :range="workflowPresets" range-key="title" :value="preferenceIndex" :disabled="preferenceLoading || busy || !preferenceReady" @change="selectPreference">
              <view class="plain">{{ workflowPresets[preferenceIndex].title }} ⌄</view>
            </picker>
            <workflow-options v-model="preference" project-level :personal="preference.preset === 'personal'" :disabled="preferenceLoading || busy || !preferenceReady" />
            <button v-if="preferenceReady" class="primary" :disabled="busy" @click="savePreference">保存默认工作流</button>
            <button v-else-if="!preferenceLoading" class="secondary" @click="readPreference">重新读取</button>
            <p v-else class="muted small" role="status">正在读取默认设置…</p>
          </section>
          <div class="account-actions">
            <button class="secondary" :disabled="busy" @click="changePassword">修改密码</button>
            <button class="secondary" :disabled="busy" @click="signOut">退出登录</button>
          </div>
        </section>
        <section v-else-if="tab === 'detail' && detailId" class="detail-view">
          <button class="secondary" type="button" @click="backFromTask">← {{ detailBackTitle }}</button>
          <task-detail :key="detailId" :id="detailId" :requested-version="detailVersion" :uid="viewerUid"
            @open="openTask" @changed="updateTaskViews" />
        </section>
        <section class="single-panel" v-else-if="tab === 'projects'">
          <div class="panel-heading"><h2>我的项目</h2><button class="secondary" @click="join">邀请码加入</button></div>
          <section v-for="group in projectGroups" :key="group.name" class="section">
            <h3>{{ group.name }}</h3>
            <button v-for="item in group.items" :key="item.projectId" class="attention-row" @click="switchProject(item.projectId)">
              <span><strong>{{ item.name }}</strong><small>{{ item.dueAt ? formatTime(item.dueAt) : '未设截止' }} · {{ roleLabels[item.role] }}</small></span>
              <span>{{ metrics[item.projectId] || '查看项目' }} →</span>
            </button>
            <p v-if="!group.items.length" class="empty">暂无项目</p>
          </section>
        </section>
        <view v-else-if="!project && tab !== 'recycle'" class="panel empty">
          <text class="heading">还没有项目</text>
          <text class="muted">创建项目后，即可分配任务和编排依赖。</text>
          <button class="plain primary" @click="editProject(false)">新建项目</button>
          <button class="plain" @click="join">邀请码加入</button>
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
                  <picker mode="date" :value="taskDate" @change="taskDate = $event.detail.value"><view class="plain">{{ taskDate || '截止日期' }} ⌄</view></picker>
                  <button class="text-button" @click="taskDate = today()">今日到期</button>
                  <button class="text-button" @click="onlyMine = !onlyMine">{{ onlyMine ? '仅我的任务' : '项目全部' }} ⇄</button>
                  <button v-if="taskDate" class="text-button" @click="taskDate = ''">清除日期</button>
                  <button v-if="manager" class="text-button" @click="batchMode = !batchMode; checked = []">{{ batchMode ? '取消多选' : '多选撤回' }}</button>
                  <picker v-if="manager && batchMode" :range="batchActions" range-key="label" :value="batchActionIndex" :disabled="busy" @change="batchActionIndex = Number($event.detail.value); checked = []">
                    <view class="plain filter-control">{{ batchActions[batchActionIndex].label }} ⌄</view>
                  </picker>
                </view>
                <p v-if="!visibleTasks.length" class="empty">没有匹配的任务。</p>
                <div v-for="(item,index) in visibleTasks" :key="item.taskId" class="index-entry">
                  <button v-if="batchMode && manager && withdrawable(item)" class="text-button" :aria-pressed="checked.includes(item.taskId)" @click="toggleCheck(item.taskId)">{{ checked.includes(item.taskId) ? '☑' : '☐' }}</button>
                  <button class="task-select" @click="inspectTask(item.taskId)">
                    <strong>{{ item.title }}</strong>
                    <span class="row-meta"><span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span><small>{{ names[item.assigneeUid] || '待分配' }} {{ taskDate ? formatTime(item.dueAt).slice(-5) : '' }}</small></span>
                  </button>
                  <template v-if="manager && !taskDate && !batchMode">
                    <button class="text-button" title="本机上移" :disabled="!index" @click="moveTask(index,-1)">↑</button>
                    <button class="text-button" title="本机下移" :disabled="index === visibleTasks.length-1" @click="moveTask(index,1)">↓</button>
                  </template>
                </div>
                <p v-if="manager && !taskDate && !batchMode" class="small muted">上下移动仅保存在本机。</p>
                <button v-if="manager && batchMode" class="secondary batch" :disabled="busy || !checked.length" @click="withdrawChecked">逐项预览撤回（{{ checked.length }}）</button>
            </view>
            <view v-else class="inspector">
              <template v-if="selected">
                <view class="between"><text class="section-title">{{ selected.title }}</text><text class="badge">{{ statusLabels[selected.status] || selected.status }}</text></view>
                <view class="facts">
                  <text>执行人</text>
                  <view class="fact-person"><member-avatar :src="avatars[selected.assigneeUid]" :name="names[selected.assigneeUid]" :size="20" :role="roles[selected.assigneeUid]" /><text>{{ names[selected.assigneeUid] || '待分配' }}</text></view>
                  <text>计划开始</text><text>{{ selected.plannedStartAt ? formatTime(selected.plannedStartAt) : '前置通过后' }}</text>
                  <text>截止时间</text><text>{{ selected.dueAt ? formatTime(selected.dueAt) : '未设置' }}</text>
                  <text>开工方式</text><text>{{ selected.startMode === 'automatic' ? '满足条件自动开工' : '执行人手动开工' }}</text>
                  <text>审核方式</text><text>{{ selected.reviewMode === 'executor' ? '提交即完成' : '人工审核' }}</text>
                  <template v-if="selected.reviewMode !== 'executor'">
                    <text>审核人</text>
                    <view class="fact-reviewers">
                      <avatar-stack v-if="reviewerMembers(selected).length" :members="reviewerMembers(selected)" :max="4" :size="20" />
                      <text>{{ reviewerText(selected) }}</text>
                    </view>
                  </template>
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
                  <template v-if="manager">
                  <button class="plain" :disabled="busy" @click="editTask(selected)">{{ selected.status === 'approved' ? '推进方式' : '编辑任务' }}</button>
                  <button v-if="selected.status === 'draft'" class="plain primary" :disabled="busy" @click="publish(selected)">发布任务</button>
                  <button v-else class="plain primary" @click="openDelivery(selected.taskId)">成果与审核</button>
                  <button v-if="selected.status === 'approved'" class="plain" :disabled="busy" @click="openRisk(selected, 'revoke_acceptance')">撤回验收</button>
                  <button v-if="reviewStates.includes(selected.status)" class="plain" :disabled="busy" @click="openRisk(selected, 'update_review_basis')">调整验收依据</button>
                  <button class="plain" :disabled="busy" @click="removeTask">删除任务</button>
                  <button v-if="['waiting', 'scheduled', 'ready'].includes(selected.status)" class="plain" :disabled="busy" @click="withdrawPublication">撤回派发</button>
                  </template>
                </view>
              </template>
              <text v-else class="hint">选中任务查看计划和前置依赖。</text>
            </view>
            </view>
          </view>

          <section v-else-if="tab === 'delivery'" class="single-panel">
            <div class="panel-heading"><h2>{{ manager ? '成果与审核' : '成果记录' }}</h2></div>
            <div v-if="delivery" :class="{'delivery-layout':manager}">
              <aside v-if="manager" class="review-queue" aria-label="待我审核">
                <h3>待我审核 <span>{{ myReviews.length }}</span></h3>
                <button v-for="item in myReviews" :key="item.taskId" :aria-current="delivery.taskId === item.taskId ? 'true':'false'" @click="openDelivery(item.taskId, item.submission?.submissionId)">
                  <strong>{{ item.title }}</strong><span><span class="tag" :class="item.status">{{ statusLabels[item.status] }}</span><small>{{ names[item.assigneeUid] }}</small></span>
                </button>
                <p v-if="!myReviews.length" class="muted small">当前没有可由你处理的审核。</p>
              </aside>
              <section class="delivery-content">
                <div class="delivery-controls"><label>任务 <picker :range="published" range-key="title" :value="published.indexOf(delivery)" @change="openDelivery(published[$event.detail.value].taskId)">{{ delivery.title }} ⌄</picker></label></div>
                <task-detail :key="delivery.taskId" :id="delivery.taskId" :requested-version="deliveryVersion" :uid="viewerUid" embedded
                  @open="openTask" @changed="updateTaskViews" />
              </section>
            </div>
            <p v-else class="empty">当前没有可查看的任务。</p>
          </section>

          <view v-else-if="tab === 'members'" class="panel">
            <button v-if="!owner" class="secondary" @click="leave">退出项目</button>
            <view class="between"><text class="section-title">项目成员</text><button v-if="owner && !personalProject" class="plain" :disabled="busy" @click="newInvite">生成邀请码</button></view>
            <view v-if="invite" class="record between"><text selectable>{{ invite.code }} · 有效至 {{ formatTime(invite.expiresAt) }}</text><button class="plain" @click="copyInvite">复制</button></view>
            <view v-for="member in members" :key="member.uid" class="record between member-record">
              <view class="member-id">
                <member-avatar :src="member.avatar" :name="member.nickname" :size="34" :role="member.role" />
                <view class="member-copy">
                  <view class="row"><text class="task-name">{{ member.nickname }}</text><text class="badge role" :class="member.role">{{ roleLabels[member.role] }}</text></view>
                  <text class="hint">待办 {{ memberTodo(member.uid) }} · 待审 {{ memberCount(member.uid,'pending_review') + memberCount(member.uid,'recheck') }} · 逾期 {{ progress?.byAssignee?.find(row => row.uid === member.uid)?.overdue || 0 }} · 已通过 {{ memberCount(member.uid, 'approved') }} · 加入于 {{ formatTime(member.joinedAt) }}</text>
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

          <view v-else-if="tab === 'activity'" class="single-panel">
            <div class="panel-heading"><h2>项目动态</h2><div class="actions"><button class="secondary" @click="unread = !unread">{{ unread ? '显示全部' : '只看未读' }}</button><button class="secondary" :disabled="busy" @click="refreshTab">刷新</button></div></div><p class="muted">本项目发给我的通知</p>
            <button class="personal-row" v-for="item in messages" :key="item.notificationId" @click="readMessage(item)">
              <strong>{{ item.taskTitle || item.projectName }}</strong><span>{{ notificationLabels[item.type] || '任务动态' }}</span>
              <small>{{ formatTime(item.createdAt) }} {{ item.readAt ? '' : ' · 未读' }}</small>
            </button>
            <p v-if="!busy && !messages.length" class="empty">暂无通知。</p>
          </view>
          <view v-else-if="tab === 'recycle'" class="single-panel">
            <view class="between"><text class="section-title">最近删除</text><button class="plain" :disabled="busy" @click="loadRecycle">刷新</button></view>
            <text class="label">已删除的项目</text>
            <view v-for="item in deletedProjects" :key="item.projectId" class="record between">
              <view><text class="task-name">{{ item.name }}</text><text class="hint">删除于 {{ formatTime(item.deletedAt) }} · 恢复期至 {{ formatTime(item.restoreUntil) }}</text></view>
              <view class="toolbar">
                <button v-if="!item.purgeJobId && !purgeDue(item)" class="plain" :disabled="busy" @click="restoreProject(item)">恢复</button>
                <button v-else-if="item.purgeJobId" class="plain" :disabled="busy" @click="readDeletionJob(item.purgeJobId)">清理进度</button>
                <button v-if="!item.purgeJobId && purgeDue(item)" class="plain" :disabled="busy" @click="confirmPurge('project', item)">永久删除</button>
              </view>
            </view>
            <text v-if="!deletedProjects.length" class="hint">没有已删除的项目。</text>
            <text class="label">已删除的任务</text>
            <view v-for="item in deletedTasks" :key="item.taskId" class="record between">
              <view><text class="task-name">{{ item.title }}</text><text class="hint">删除于 {{ formatTime(item.deletedAt) }} · 恢复期至 {{ formatTime(item.restoreUntil) }} · 原状态 {{ statusLabels[item.status] || item.status }}</text></view>
              <view class="toolbar">
                <button v-if="!item.purgeJobId && !purgeDue(item)" class="plain" :disabled="busy" @click="openRestoreTask(item)">恢复</button>
                <button v-else-if="item.purgeJobId" class="plain" :disabled="busy" @click="readDeletionJob(item.purgeJobId)">清理进度</button>
                <button v-if="owner && !item.purgeJobId && purgeDue(item)" class="plain" :disabled="busy" @click="confirmPurge('task', item)">永久删除</button>
              </view>
            </view>
            <text v-if="!deletedTasks.length" class="hint">没有已删除的任务。</text>
            <text v-if="purgeJob" class="hint">{{ purgeJob.status === 'completed' ? '永久删除完成' : '云端清理中' }}</text>
          </view>
        </template>
  </main>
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
          <p v-if="dialog.batch" class="hint">{{ dialog.batch.index }} / {{ dialog.batch.total }} · {{ taskNames[dialog.id] }}</p>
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
        <template v-else-if="dialog.kind === 'restore-task'">
          <p class="hint">任务会恢复到工作网络。原前置任务须仍可用。</p>
          <template v-if="dialog.reconnectOptions.length">
            <text class="label">重新连接可用的后续任务（选填）</text>
            <checkbox-group @change="dialog.reconnect = $event.detail.value">
              <label v-for="task in dialog.reconnectOptions" :key="task.taskId" class="check">
                <checkbox :value="task.taskId" :checked="dialog.reconnect.includes(task.taskId)" :disabled="busy" />{{ task.title }}
              </label>
            </checkbox-group>
          </template>
          <p v-if="dialog.missingLinks" class="hint">另有 {{ dialog.missingLinks }} 条原后续依赖因任务状态或权限无法恢复。</p>
          <template v-if="dialog.adjustable">
            <text class="label">恢复时调整执行人（选填）</text>
            <picker :range="restoreMemberChoices" range-key="nickname" :disabled="busy" @change="dialog.assigneeUid = restoreMemberChoices[$event.detail.value].uid">
              <view class="input">{{ names[dialog.assigneeUid] || '沿用原执行人' }} ⌄</view>
            </picker>
            <text class="label">恢复时调整截止时间（选填，北京时间）</text>
            <input class="input" v-model="dialog.dueAt" placeholder="YYYY-MM-DD HH:mm" :disabled="busy" />
          </template>
          <view class="toolbar dialog-actions"><button class="plain primary" :disabled="busy" @click="restoreTask">确认恢复</button></view>
        </template>
        <template v-else-if="dialog.kind === 'password'">
          <text class="label">旧密码</text><input class="input" type="password" v-model="dialog.oldPassword" maxlength="20" placeholder="请输入旧密码" />
          <text class="label">新密码</text><input class="input" type="password" v-model="dialog.newPassword" maxlength="20" placeholder="6–20 位" />
          <text class="label">确认新密码</text><input class="input" type="password" v-model="dialog.newPassword2" maxlength="20" placeholder="再次输入新密码" />
          <view class="toolbar dialog-actions"><button class="plain primary" :disabled="busy" @click="submitPassword">确认修改</button></view>
        </template>
        <template v-else-if="dialog.kind === 'invite'">
          <text class="label">邀请码</text><input class="input" v-model="dialog.code" maxlength="64" placeholder="填写邀请码" @confirm="submitInvite" />
          <view class="toolbar dialog-actions"><button class="plain primary" :disabled="busy" @click="submitInvite">加入项目</button></view>
        </template>
      </view>
    </view>
  </view>
</template>

<script>
import '@/styles/workbench.css'
import PersonalDesk from './personal.vue'
import TaskDetail from '@/components/task-detail/task-detail.vue'
import WorkflowOptions from '@/components/workflow-options/workflow-options.vue'
import PlanGraph from '@/components/plan-graph/plan-graph.vue'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import AvatarStack from '@/components/member-avatar/avatar-stack.vue'
import { dateParts, notificationLabels, callProject, listAll, requestId, statusLabels, roleLabels, formatTime, memberDirectory, workflowPresets, workflowSettings } from '@/services/project.js'
import { formatDependencyError } from '@/services/task-network.mjs'
import { mutations, store } from '@/uni_modules/uni-id-pages/common/store.js'
import routes from '@/pages.json'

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
  components: { PersonalDesk, TaskDetail, PlanGraph, MemberAvatar, AvatarStack, WorkflowOptions },
  data() {
    return {
      tabs: [
        {id:'personal', title:'个人工作台', icon:'personal'}, {id:'overview', title:'项目概览', icon:'overview'},
        {id:'plan', title:'工作网络', icon:'plan'}, {id:'delivery', title:'成果与审核', icon:'review'},
        {id:'account', title:'我的账户', extra:true}, {id:'detail', title:'任务详情', extra:true},
        {id:'members', title:'项目成员', extra:true}, {id:'projects', title:'我的项目', extra:true}, {id:'activity', title:'项目动态', icon:'log'},
        {id:'recycle', title:'最近删除', icon:'trash'}
      ],
      themes: [{id:'mint',name:'薄荷水波'}, {id:'amber',name:'琥珀风场'}, {id:'space',name:'深空轨道'}],
      themeIndex: [0,1,2].includes(uni.getStorageSync('yx-theme')) ? uni.getStorageSync('yx-theme') : 0,
      motion: uni.getStorageSync('yx-motion') !== false, light: {}, expanded: true, refreshId: 0,
      activity: [], notificationLabels, unread:false, metrics:{},
      detailId:'', detailVersion:'', detailBack:'personal', deliveryVersion:'', dependencyNotice:'',
      preference:workflowSettings(), preferenceReady:false, preferenceLoading:false,
      taskDate:'', onlyMine:false, localOrder:[], checked:[], batchMode:false, batchActionIndex:0,
      batchActions:[{ id:'withdraw_publication', label:'撤回派发' }, { id:'revoke_acceptance', label:'撤回验收' }],
      policies: [{ id: 'preserve', title: '一级 · 保留原通过结果' }, { id: 'automatic', title: '二级 · 受影响成果进入复核' }, { id: 'owner_confirmation', title: '三级 · 组长确认后进入复核' }],
      projects: [], project: null, tasks: [], reviews: [], members: [], formerMembers: [], progress: null, invite: null,
      deletedProjects: [], deletedTasks: [], purgeJob: null,
      sidebarCollapsed: false, taskPaneOpen: false, taskPaneView: 'detail', taskQuery: '', taskFilterIndex: 0,
      taskFilters: [
        { label: '全部状态', states: [] }, { label: '待审核 / 复核', states: ['pending_review', 'recheck'] },
        { label: '等待前置', states: ['waiting'] }, { label: '处理中', states: ['ready', 'in_progress', 'changes_requested'] },
        { label: '已通过', states: ['approved'] }, { label: '草稿', states: ['draft'] }, { label: '已逾期', states: [] }
      ],
      tab: 'personal', selectedId: '', viewerUid: '', dialog: null, busy: false, failure: '', statusLabels, roleLabels, reviewStates, workflowPresets
    }
  },
  computed: {
    messages() { return this.activity.filter(row => !this.unread || !row.readAt) },
    myReviews() { return this.reviews.filter(row => row.canReview) },
    published() { return this.tasks.filter(task => task.status !== 'draft') },
    delivery() { return this.published.find(row => row.taskId === this.selectedId) || this.published[0] },
    detailBackTitle() { return this.tabs.find(item => item.id === this.detailBack)?.title || '工作台' },
    preferenceIndex() { return Math.max(0, this.workflowPresets.findIndex(item => item.id === this.preference.preset)) },
    batchAction() { return this.batchActions[this.batchActionIndex].id },
    projectGroups() {
      return ['我创建的','我加入的'].map((name,i) => ({name, items:this.projects.filter(item => (item.createdBy === this.viewerUid) === (i === 0))}))
    },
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
    following() { return this.tasks.filter(task => task.prerequisiteIds?.includes(this.selectedId)) },
    taskOptions() { return this.tasks.filter(task => task.taskId !== this.dialog?.id) },
    memberChoices() { return [{ uid: '', nickname: '暂未分配' }, ...this.members] },
    reviewerChoices() { return this.members.filter(member => member.uid !== this.dialog?.assigneeUid && ['owner', 'admin'].includes(member.role)) },
    restoreMemberChoices() { return [{ uid: '', nickname: '沿用原执行人' }, ...this.members] },
    handoffChoices() { return this.members.filter(member => member.uid !== this.selected?.assigneeUid) },
    policyIndex() { return Math.max(0, this.policies.findIndex(item => item.id === this.dialog?.policy)) },
    personalProject() { return this.project?.workflow?.preset === 'personal' },
    availableWorkflows() {
      return this.dialog?.id ? workflowPresets.filter(item => (item.id === 'personal') === this.personalProject) : workflowPresets
    },
    workflowIndex() { return Math.max(0, this.availableWorkflows.findIndex(item => item.id === this.dialog?.workflow?.preset)) }
  },
  watch: {
    themeIndex(value) { uni.setStorageSync('yx-theme', value); this.syncTheme() },
    motion(value) { uni.setStorageSync('yx-motion', value) },
    tab() { if (!this.busy) this.refreshTab() }
  },
  onShow() {
    // #ifdef H5
    window.addEventListener('keydown', this.shortcut)
    this.observePickerPopups()
    // #endif
    const { uid: accountId, tokenExpired } = uniCloud.getCurrentUserInfo()
    const uid = tokenExpired > Date.now() ? accountId || '' : ''
    if (this.viewerUid && uid !== this.viewerUid) Object.assign(this.$data, this.$options.data())
    this.viewerUid = uid
    this.syncTheme()
    this.load()
  },
  onHide() { this.detach() },
  onUnload() { this.detach() },
  onPullDownRefresh() { this.load().finally(() => uni.stopPullDownRefresh()) },
  methods: {
    formatTime,
    observePickerPopups() {
      // #ifdef H5
      if (this.pickerObserver) return
      const clamp = () => {
        const pad = 8
        for (const container of document.querySelectorAll('.uni-picker-container')) {
          if (getComputedStyle(container).display === 'none') continue
          const popup = container.querySelector('.uni-picker-custom')
          if (!popup) continue
          const rect = popup.getBoundingClientRect()
          if (rect.right > innerWidth - pad) {
            popup.style.left = Math.max(pad, rect.left - (rect.right - (innerWidth - pad))) + 'px'
          }
        }
      }
      this.pickerObserver = new MutationObserver(clamp)
      this.pickerObserver.observe(document.querySelector('uni-app') || document.body, { attributes: true, attributeFilter: ['style'], subtree: true })
      // #endif
    },
    syncTheme() {
      // #ifdef H5
      this.$nextTick(() => {
        const root = document.querySelector('.yx-final')
        if (!root) return
        const style = getComputedStyle(root)
        const host = document.documentElement
        for (const name of ['--paper', '--soft', '--soft-hover', '--accent', '--accent-strong', '--on-accent', '--accent-border', '--accent-line', '--ink', '--muted', '--line', '--tint', '--canvas-float-shadow']) {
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
    async signOut() { if (!this.busy) await mutations.logout() },
    async submitPassword() {
      const dialog = this.dialog
      if (!dialog.oldPassword || !dialog.newPassword) { this.failure = '请填写旧密码和新密码'; return }
      if (dialog.newPassword.length < 6 || dialog.newPassword.length > 20) { this.failure = '新密码需为 6–20 位'; return }
      if (dialog.newPassword !== dialog.newPassword2) { this.failure = '两次输入的新密码不一致'; return }
      this.busy = true
      this.failure = ''
      try {
        const uniIdCo = uniCloud.importObject('uni-id-co', { customUI: true })
        const result = await uniIdCo.updatePwd({ oldPassword: dialog.oldPassword, newPassword: dialog.newPassword })
        if (result?.errCode !== undefined && result.errCode !== 0) throw new Error(result.errMsg || result.message || '修改密码失败')
        this.dialog = null
        uni.showToast({ title: '密码已修改，请重新登录', icon: 'none' })
        uni.removeStorageSync('uni_id_token')
        uni.setStorageSync('uni_id_token_expired', 0)
        setTimeout(() => uni.redirectTo({ url: '/uni_modules/uni-id-pages/pages/login/login-withpwd' }), 700)
      } catch (error) {
        this.failure = error.message || '修改密码失败'
      } finally {
        this.busy = false
      }
    },
    join() { if (this.busy) return; this.failure = ''; this.dialog = { kind: 'invite', title: '加入项目', code: '' } },
    submitInvite() {
      const code = (this.dialog.code || '').trim()
      if (!code) { this.failure = '请填写邀请码'; return }
      this.run(async () => {
        const item = await callProject('joinProject', { code })
        this.dialog = null
        await this.readProjects()
        await this.readProject(item.projectId)
        this.tab = 'overview'
        uni.showToast({ title: item.alreadyMember ? '你已加入该项目' : '已加入项目', icon: 'none' })
      })
    },
    leave() {
      const projectId = this.project.projectId
      this.confirmDialog('退出项目',this.project.name,()=>this.run(async () => {
        await callProject('leaveProject',{projectId})
        this.project = null
        this.members = []; this.tasks = []; this.reviews = []
        await this.readProjects()
        if (this.projects.length) await this.readProject(this.projects[0].projectId)
        this.tab = 'personal'
      }))
    },
    detach() {
      // #ifdef H5
      window.removeEventListener('keydown', this.shortcut)
      if (this.pickerObserver) { this.pickerObserver.disconnect(); this.pickerObserver = null }
      // #endif
    },
    shortcut(event) {
      if (event.key === 'Escape' && this.dialog) { this.close(); return }
      if (this.busy || this.dialog || !this.project || event.target.closest?.('input,textarea,select,[contenteditable]')) return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        this.focusTaskSearch()
      } else if (event.key === 'n' && this.tab === 'plan' && this.manager && !this.busy) this.editTask(null)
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
      if (this.tab === 'account' && !this.preferenceReady) return this.readPreference()
      if (this.tab === 'recycle') return this.loadRecycle()
      if (this.tab === 'projects') {
        this.metrics = {}
        const metrics = this.metrics
        const queue = [...this.projects]
        const worker = async () => {
          while (queue.length && this.tab === 'projects') {
            const {projectId} = queue.shift()
            try {
              const [people, stats] = await Promise.all([listAll('listMembers',{projectId}), callProject('getProjectProgress',{projectId})])
              if (this.metrics === metrics) metrics[projectId] = people.length+' 人 · 已完成 '+stats.approved+'/'+stats.total
            } catch (error) { this.failure = error.message }
          }
        }
        return Promise.all([worker(),worker()])
      }
      if (this.tab === 'activity' && this.project) {
        this.activity = []
        return this.run(async () => {
          this.activity = (await listAll('listMyNotifications')).filter(row => row.projectId === this.project?.projectId)
        })
      }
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
      this.tab = 'plan'
      this.$nextTick(() => this.$refs.workGraph?.focusSearch())
    },
    openTask(id, version = '') {
      if (!id) return
      if (this.tab !== 'detail') this.detailBack = this.tab
      this.detailId = id
      this.detailVersion = version
      this.tab = 'detail'
    },
    backFromTask() {
      this.tab = this.detailBack
      this.detailId = ''
      this.detailVersion = ''
    },
    openDelivery(taskId, version = '') {
      if (!taskId) return
      this.selectedId = taskId
      this.deliveryVersion = version
      this.tab = 'delivery'
    },
    updateTaskViews(projectId) {
      this.refreshId++
      if (projectId === this.project?.projectId) return this.run(() => this.readProject(projectId))
    },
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
    async readProjects() { this.projects = await listAll('listMyProjects') },
    load() {
      if (!this.viewerUid) { this.project = null; this.selectedId = ''; this.failure = ''; return Promise.resolve() }
      return this.run(async () => {
        await this.readProjects()
        const next = this.projects.find(item => item.projectId === this.project?.projectId) || this.projects[0]
        if (next) await this.readProject(next.projectId)
        else { this.project = null; this.selectedId = ''; this.tasks = []; this.members = []; this.reviews = [] }
      }).then(() => {
        if (this.project) this.refreshId++
        return this.refreshTab()
      })
    },
    goAccount() {
      if (!this.viewerUid) return uni.navigateTo({ url: '/' + routes.uniIdRouter.loginPage })
      this.tab = 'account'
    },
    async readPreference() {
      if (!this.viewerUid || this.preferenceLoading) return
      const uid = this.viewerUid
      this.preferenceLoading = true
      this.failure = ''
      try {
        const { workflow } = await callProject('getWorkflowPreferences')
        if (uid !== this.viewerUid) return
        this.preference = workflowSettings(workflow)
        this.preferenceReady = true
      } catch (error) {
        if (uid === this.viewerUid) this.failure = error.message
      } finally {
        if (uid === this.viewerUid) this.preferenceLoading = false
      }
    },
    selectPreference(event) {
      const preset = this.workflowPresets[Number(event.detail.value)]?.id
      if (preset) this.preference = workflowSettings({ preset })
    },
    savePreference() {
      return this.run(async () => {
        const { workflow } = await callProject('setWorkflowPreferences', { workflow: this.preference })
        this.preference = workflowSettings(workflow)
        uni.showToast({ title: '已保存', icon: 'success' })
      })
    },
    toggleProjectList() {
      if (this.sidebarCollapsed) {
        this.sidebarCollapsed = false
        this.expanded = true
        return
      }
      // #ifdef H5
      if (matchMedia('(max-width:760px)').matches) {
        this.tab = 'projects'
        return
      }
      // #endif
      this.expanded = !this.expanded
    },
    switchProject(projectId) {
      return this.run(async () => {
        this.dialog = null
        await this.readProject(projectId)
        this.tab = 'overview'
        this.taskPaneOpen = false
        this.taskQuery = ''
        this.taskFilterIndex = 0
        this.deliveryVersion = ''
        this.dependencyNotice = ''
      })
    },
    async readProject(projectId) {
      const project = await callProject('getProject', { projectId })
      const manager = ['owner','admin'].includes(project.role)
      const changed = this.project?.projectId !== projectId
      if (changed) {
        this.invite = null
        this.taskDate = ''; this.onlyMine = false
        this.checked = []; this.batchMode = false; this.batchActionIndex = 0
      }
      const query = { projectId }
      const [members, tasks, reviews, progress] = await Promise.all([
        listAll('listMembers', query), listAll('listProjectTasks', { ...query, includeDrafts: manager }),
        manager ? listAll('listPendingReviews', query) : [], callProject('getProjectProgress', query)
      ])
      Object.assign(this, { project, members, tasks, reviews, progress, formerMembers: [] })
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
        this.tab = 'overview'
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
      if (this.busy || !this.manager) return
      this.failure = ''
      this.dependencyNotice = ''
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
        const projectId = this.project.projectId
        try {
          await callProject('updateTaskPlan', { taskId: to, version: item.version, changes: { prerequisiteIds } })
          await this.readProject(projectId)
        } catch (error) {
          this.dependencyNotice = formatDependencyError(error, this.taskNames)
          if (['VERSION_CONFLICT', 'TASK_LOCKED', 'DEPENDENCY_CYCLE'].includes(error.code)) {
            try { await this.readProject(projectId) } catch (_) { /* Preserve the cloud operation's reason. */ }
          }
        }
      })
    },
    openRisk(task, action, dependencies, batch = null) {
      this.failure = ''
      const existing = [...(task.prerequisiteIds || [])]
      this.dialog = { kind: 'risk', title: action === 'revoke_acceptance' ? '撤回验收' : '调整验收依据', id: task.taskId,
        action, batch, reason: batch?.reason || '', deliverable: task.deliverable, acceptanceCriteria: task.acceptanceCriteria,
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
        const { preview: { revision, confirmation }, batch, reason } = this.dialog
        try { await callProject('confirmReviewChange', { ...this.riskPayload(), revision, confirmation }) }
        catch (error) { this.dialog.preview = null; throw error }
        this.dialog = null
        await this.readProject(this.project.projectId)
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
          const taskIds = error.data?.taskIds || (error.data?.taskId ? [error.data.taskId] : [])
          if (!taskIds.length) throw error
          const deleted = valuesBy(this.deletedTasks, 'taskId', 'title')
          throw new Error(error.message + '：' + taskIds.map(id => this.taskNames[id] || deleted[id] || id).join('、'))
        }
        this.dialog = null
        await this.readRecycle()
        await this.readProject(this.project.projectId)
        uni.showToast({ title: '任务已恢复', icon: 'success' })
      })
    },
    purgeDue(item) { return Number.isFinite(item.restoreUntil) && item.restoreUntil <= Date.now() },
    confirmPurge(kind, item) {
      uni.showModal({
        title: '永久删除',
        content: '「' + (item.name || item.title) + '」的成果与关联附件将由云端永久清理。',
        success: ({ confirm }) => {
          if (!confirm) return
          this.confirmDialog('确认永久删除', '清理后无法恢复，请再次确认。', () => {
            return kind === 'project' ? this.purgeProject(item) : this.purgeTask(item)
          })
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
          title: (action === 'delete' ? '删除任务 · ' : '撤回派发 · ') + task.title,
          content: (action === 'delete' ? '删除后任务进入最近删除，历史保留。' : '撤回派发后任务退回草稿。') +
            (preview.successors?.length ? '将断开以下后续任务的依赖，可能触发自动开工。' + preview.successors.map(row => row.title).join('、') : ''),
          success: ({ confirm }) => resolve(confirm),
          fail: () => resolve(false)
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
        content: '项目进入最近删除，30 天内可恢复。确认删除「' + project.name + '」？',
        success: ({ confirm }) => {
          if (!confirm) return
          this.run(async () => {
            await callProject('deleteProject', { projectId: project.projectId, revision: project.revision })
            this.project = null
            this.selectedId = ''
            this.tasks = []; this.members = []; this.reviews = []
            await this.readProjects()
            if (this.projects.length) await this.readProject(this.projects[0].projectId)
            this.tab = 'personal'
          })
        }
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
.plain,.task-row{margin:0;font-size:13px;line-height:1.45;color:var(--ink);background:var(--paper);border:1px solid var(--line);border-radius:6px;font-family:inherit}
.plain{padding:5px 9px;font-weight:650;white-space:nowrap}
.plain.primary{background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.plain.light{color:var(--accent)}
.plain[disabled]{opacity:.48}
.plain::after,.task-row::after,.rail-button::after{border:0}
.panel,.task-pane{background:var(--paper);border:1px solid var(--line);border-radius:12px;box-shadow:0 2px 9px #24382c0a}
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
.dialog{width:min(530px,100%);max-height:90vh;overflow:auto;padding:20px;background:linear-gradient(180deg,var(--paper),var(--soft));border:1px solid var(--accent-border);box-shadow:0 16px 75px var(--canvas-float-shadow),0 0 0 3px var(--tint);border-radius:14px;box-sizing:border-box}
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
