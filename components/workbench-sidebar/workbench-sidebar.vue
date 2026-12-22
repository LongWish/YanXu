<template>
  <aside class="app-sidebar" id="app-sidebar" aria-label="侧栏">
    <div class="sidebar-head">
      <button class="rail-toggle" id="sidebar-toggle" type="button" :aria-expanded="!collapsed" aria-controls="sidebar-content"
        :title="sidebarAction" :aria-label="sidebarAction" @click="$emit('toggle')"><i class="icon icon-panel" aria-hidden="true"></i></button>
      <span class="sidebar-wordmark"><i class="brand-mark" aria-hidden="true"></i><span>研序<small>项目协作</small></span></span>
    </div>
    <div class="sidebar-content" id="sidebar-content">
      <div class="sidebar-actions">
        <button id="new-project" :disabled="busy" @click="$emit('create')" class="side-item side-create" type="button" title="新建项目" aria-label="新建项目"><i class="icon icon-plus" aria-hidden="true"></i><span>新建项目</span></button>
        <button id="find-task" :disabled="!canSearch" @click="$emit('search')" class="side-item" type="button" title="查找任务" aria-label="查找任务"><i class="icon icon-search" aria-hidden="true"></i><span>查找任务</span><kbd>Ctrl K</kbd></button>
      </div>

      <nav class="side-nav" aria-label="工作台导航">
        <template v-for="item in items" :key="item.id">
          <h2 v-if="item.id === 'overview'">项目工作</h2>
          <h2 v-if="item.id === 'activity'">管理记录</h2>
          <button class="side-item" :disabled="busy" :class="{selected:tab === item.id}" :title="item.title" :aria-label="item.title" :aria-current="tab === item.id ? 'page' : 'false'" @click="$emit('navigate', item.id)">
            <i class="icon" :class="'icon-' + item.icon"></i><span>{{ item.id === 'delivery' && !manager ? '成果记录' : item.title }}</span>
            <b id="sidebar-review-count" v-if="item.id === 'delivery' && reviewCount">{{ reviewCount }}</b>
          </button>
        </template>
      </nav>
      <div class="sidebar-projects">
        <button class="side-item projects-heading" title="切换项目" :aria-expanded="projectListOpen" aria-controls="sidebar-project-list" @click="$emit('projects')">
          <i class="icon icon-project"></i><span>切换项目</span><i class="wb-chevron" aria-hidden="true"></i>
        </button>
        <div id="sidebar-project-list" class="project-list-reveal" :class="{ 'is-open': projectListOpen }" :inert="projectListOpen ? undefined : true" :aria-hidden="!projectListOpen">
          <div class="project-list-clip">
            <div class="project-list">
              <template v-for="group in projectGroups" :key="group.id">
                <component :is="'button'" v-if="group.id === 'completed'" class="completed-projects-toggle" type="button"
                  :aria-expanded="completedOpen" aria-controls="sidebar-completed-projects" @click="completedOpen = !completedOpen">
                  <span>已完成项目</span><span class="completed-projects-count">{{ group.items.length }}</span><i class="wb-chevron" aria-hidden="true"></i>
                </component>
                <div :id="group.id === 'completed' ? 'sidebar-completed-projects' : undefined"
                  :class="{ 'project-list-reveal': group.id === 'completed', 'is-open': completedOpen }"
                  :inert="group.id === 'completed' && !completedOpen ? true : undefined"
                  :aria-hidden="group.id === 'completed' && !completedOpen ? true : undefined">
                  <div :class="{ 'project-list-clip': group.id === 'completed' }">
                    <button v-for="item in group.items" :key="item.projectId" :title="item.name"
                      :aria-current="tab !== 'personal' && projectId === item.projectId ? 'true' : 'false'" :disabled="busy"
                      @click="$emit('select-project', item.projectId)">
                      <span>{{ item.name }}</span><small>{{ roleLabels[item.role] }}</small>
                    </button>
                  </div>
                </div>
              </template>
              <p v-if="!projects.length" class="muted small">暂无项目</p>
            </div>
          </div>
        </div>
      </div>
    </div>
    <div class="account">
      <button class="sidebar-foot" type="button" :aria-label="loggedIn ? '我的账户' : '登录'" :aria-current="tab === 'account' ? 'page' : null" @click="$emit('account')">
        <member-avatar :name="actor" :src="avatar" :size="35" tone="workbench" />
        <div class="account-text"><strong>{{ actor }}</strong><span>{{ loggedIn ? '我的账户' : '点击登录' }}</span></div>
      </button>
      <div v-if="loggedIn" class="account-pop" role="group" aria-label="账户快捷操作">
        <button class="account-item" :disabled="busy" @click="$emit('join')">加入项目</button>
        <button class="account-item" :disabled="busy" @click="$emit('password')">修改密码</button>
        <button class="account-item" :disabled="busy" @click="$emit('logout')">退出登录</button>
      </div>
    </div>
  </aside>
</template>

<script>
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import { roleLabels } from '@/services/project.js'

export default {
  components: { MemberAvatar },
  props: {
    items: { type: Array, required: true },
    projects: { type: Array, required: true },
    tab: String,
    projectId: String,
    actor: String,
    avatar: { type: [String, Object], default: '' },
    manager: Boolean,
    loggedIn: Boolean,
    canSearch: Boolean,
    busy: Boolean,
    collapsed: Boolean,
    expanded: Boolean,
    reviewCount: Number
  },
  emits: ['toggle', 'create', 'search', 'navigate', 'projects', 'select-project', 'account', 'join', 'password', 'logout'],
  data() { return { roleLabels, completedOpen: false } },
  computed: {
    sidebarAction() { return this.collapsed ? '展开侧栏' : '收起侧栏' },
    projectListOpen() { return this.expanded && !this.collapsed },
    projectGroups() {
      return [
        { id: 'active', items: this.projects.filter(project => project.completed !== true) },
        { id: 'completed', items: this.projects.filter(project => project.completed === true) }
      ].filter(group => group.items.length)
    }
  }
}
</script>

<style src="@/styles/workbench-sidebar.css"></style>
