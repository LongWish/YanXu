<template>
  <view v-if="uid" class="account">
    <image v-if="profile.avatar_file?.url" class="avatar" :src="profile.avatar_file.url" />
    <text class="title">{{ profile.nickname || profile.username || '我的账户' }}</text>
    <view class="identity">
      <text class="label">用户 ID</text>
      <text class="uid" selectable>{{ uid }}</text>
    </view>
    <view class="entries">
      <navigator class="entry" url="/pages/mobile/index">个人工作台</navigator>
      <!-- #ifdef H5 -->
      <navigator class="entry" url="/pages/manage/index">项目管理</navigator>
      <!-- #endif -->
    </view>
    <button class="sign-out" :disabled="signingOut" @click="signOut">退出登录</button>
  </view>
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

<style scoped>
.account {
  box-sizing: border-box;
  max-width: 520px;
  margin: 0 auto;
  padding: 48px 24px;
  color: #182720;
}
.avatar {
  display: block;
  width: 56px;
  height: 56px;
  margin-bottom: 20px;
  border-radius: 50%;
}
.title {
  display: block;
  margin-bottom: 28px;
  font-size: 26px;
  font-weight: 700;
}
.identity {
  padding: 18px;
  border: 1px solid #dce5de;
  border-radius: 10px;
  background: #fff;
}
.label,
.uid {
  display: block;
}
.label {
  color: #495951;
  font-size: 13px;
}
.uid {
  margin-top: 6px;
  overflow-wrap: anywhere;
}
.entries { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 20px; }
.entry { padding: 10px 14px; color: #12644f; border: 1px solid #dce5de; border-radius: 8px; }
.sign-out {
  margin-top: 24px;
}
</style>
