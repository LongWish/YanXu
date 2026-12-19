<template>
  <view v-if="uid" class="work"><view class="frame account">
    <view class="top account-header">
      <member-avatar class="avatar" :src="profile.avatar_file || profile.avatar" :name="profile.nickname || profile.username" :size="54" />
      <view>
        <text class="brand">研序</text>
        <text class="heading">{{ profile.nickname || profile.username || '我的账户' }}</text>
      </view>
    </view>
    <view class="panel identity">
      <text class="label">用户 ID</text>
      <text class="uid" selectable>{{ uid }}</text>
    </view>
    <view class="panel">
      <text class="section">新项目默认工作流</text>
      <picker :range="workflowPresets" range-key="title" :value="workflowIndex" @change="selectPreference">
        <view class="select">{{ workflowPresets[workflowIndex].title }}</view>
      </picker>
      <workflow-options v-model="preference" project-level :personal="preference.preset === 'personal'" :disabled="savingPreference" />
      <button class="btn" :disabled="savingPreference" @click="savePreference">保存默认工作流</button>
    </view>
    <view class="panel stack">
      <navigator class="entry account-entry" url="/pages/mobile/index">个人工作台</navigator>
      <!-- #ifdef H5 -->
      <navigator class="entry account-entry" url="/pages/manage/index">项目管理</navigator>
      <!-- #endif -->
    </view>
    <button class="btn sign-out" :disabled="signingOut" @click="signOut">退出登录</button>
  </view></view>
</template>

<script>
import { mutations, store } from '@/uni_modules/uni-id-pages/common/store.js'
import WorkflowOptions from '@/components/workflow-options/workflow-options.vue'
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import { callProject, workflowPresets, workflowSettings } from '@/services/project.js'
import routes from '@/pages.json'

export default {
  components: { MemberAvatar, WorkflowOptions },
  data() {
    return { uid: '', signingOut: false, workflowPresets, preference: workflowSettings(), savingPreference: false }
  },
  computed: {
    profile() {
      return store.userInfo?._id === this.uid ? store.userInfo : {}
    },
    workflowIndex() { return Math.max(0, this.workflowPresets.findIndex(item => item.id === this.preference.preset)) }
  },
  onShow() {
    const { uid, tokenExpired } = uniCloud.getCurrentUserInfo()
    this.uid = uid && tokenExpired > Date.now() ? uid : ''
    if (!this.uid) {
      uni.redirectTo({ url: '/' + routes.uniIdRouter.loginPage })
      return
    }
    if (store.userInfo?._id !== this.uid || Object.keys(store.userInfo).length === 1) {
      mutations.updateUserInfo()
    }
    this.loadPreference()
  },
  methods: {
    async loadPreference() {
      try {
        this.preference = workflowSettings((await callProject('getWorkflowPreferences')).workflow)
      } catch (_) { /* 未部署或权限不足时保留默认 */ }
    },
    selectPreference(event) {
      const preset = this.workflowPresets[Number(event.detail.value)]?.id
      if (preset) this.preference = workflowSettings({ preset })
    },
    async savePreference() {
      if (this.savingPreference) return
      this.savingPreference = true
      try {
        const result = await callProject('setWorkflowPreferences', { workflow: this.preference })
        this.preference = workflowSettings(result.workflow)
        uni.showToast({ title: '已保存', icon: 'success' })
      } catch (error) {
        uni.showToast({ title: error.message, icon: 'none' })
      } finally {
        this.savingPreference = false
      }
    },
    async signOut() {
      if (this.signingOut) return
      this.signingOut = true
      this.uid = ''
      try {
        await mutations.logout()
      } finally {
        this.signingOut = false
      }
    }
  }
}
</script>

<style scoped lang="scss">
@import '../workspace.scss';

.account { max-width: 510px; }
.account-header { align-items: center; justify-content: flex-start; gap: 14px; }
.avatar { flex: 0 0 auto; }
.identity .label { margin-top: 0; }
.uid { display: block; overflow-wrap: anywhere; }
.account-entry { font-weight: 700; }
.account-entry::after { content: '›'; float: right; color: $accent; }
.sign-out { margin-top: 3px; }
</style>
