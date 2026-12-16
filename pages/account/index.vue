<template>
  <view v-if="uid" class="work"><view class="frame account">
    <view class="top account-header">
      <view>
        <image v-if="profile.avatar_file?.url" class="avatar" :src="profile.avatar_file.url" />
        <text class="brand">研序</text>
        <text class="heading">{{ profile.nickname || profile.username || '我的账户' }}</text>
      </view>
    </view>
    <view class="panel identity">
      <text class="label">用户 ID</text>
      <text class="uid" selectable>{{ uid }}</text>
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
import routes from '@/pages.json'

export default {
  data() {
    return { uid: '', signingOut: false }
  },
  computed: {
    profile() {
      return store.userInfo?._id === this.uid ? store.userInfo : {}
    }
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
  },
  methods: {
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
.account-header { align-items: center; }
.avatar { display: block; width: 54px; height: 54px; margin-bottom: 12px; border-radius: 50%; }
.identity .label { margin-top: 0; }
.uid { display: block; overflow-wrap: anywhere; }
.account-entry { font-weight: 700; }
.account-entry::after { content: '›'; float: right; color: $accent; }
.sign-out { margin-top: 3px; }
</style>
