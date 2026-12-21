<template>
  <section class="account-view" aria-labelledby="workbench-account-title">
    <h1 id="workbench-account-title">我的账户</h1>

    <section class="account-card" aria-labelledby="account-profile-title" :aria-busy="loading">
      <header class="account-heading">
        <member-avatar :name="name" :src="profile.avatar_file" :size="42" tone="workbench" />
        <h2 id="account-profile-title">个人资料</h2>
      </header>
      <div v-if="readError" class="account-row">
        <p class="account-error" role="alert">{{ readError }}</p>
        <component :is="'button'" class="wb-control" type="button" @click="loadProfile">重试</component>
      </div>
      <div class="account-row">
        <div>
          <h3>用户名</h3>
          <p class="account-value">{{ profile.username || profilePlaceholder }}</p>
        </div>
        <span class="account-meta">用于登录</span>
      </div>
      <div class="account-row">
        <div v-if="!editing">
          <h3>昵称</h3>
          <p class="account-value">{{ profile.nickname || profilePlaceholder }}</p>
        </div>
        <component :is="'button'" v-if="!editing" ref="editButton" class="wb-control" type="button"
          :disabled="busy || loading || !!readError" @click="editNickname">修改昵称</component>
        <component :is="'form'" v-else class="nickname-form" @submit.prevent="saveNickname">
          <component :is="'label'" for="account-nickname">昵称</component>
          <component :is="'input'" id="account-nickname" ref="nicknameInput" :value="nickname" class="wb-input"
            name="nickname" autocomplete="nickname" maxlength="100" :disabled="saving" aria-describedby="nickname-hint"
            :aria-invalid="!!saveError" @input="nickname = $event.target.value; saveError = ''" @keydown.esc.stop.prevent="closeEditor" />
          <p id="nickname-hint" class="account-meta">留空时，侧栏显示用户名。</p>
          <p v-if="saveError" class="account-error" role="alert">{{ saveError }}</p>
          <div class="account-buttons">
            <component :is="'button'" class="primary" type="submit" :disabled="busy || saving || nickname.trim() === (profile.nickname || '')">{{ saving ? '保存中…' : '保存昵称' }}</component>
            <component :is="'button'" class="wb-control" type="button" :disabled="saving" @click="closeEditor">取消</component>
          </div>
        </component>
      </div>
      <p v-if="notice" class="account-notice" role="status">{{ notice }}</p>
    </section>

    <section class="account-card" aria-labelledby="account-security-title">
      <header class="account-heading"><h2 id="account-security-title">账户安全</h2></header>
      <div class="account-row">
        <div>
          <h3>登录密码</h3>
          <p class="account-meta">修改后需要重新登录。</p>
        </div>
        <component :is="'button'" class="wb-control" type="button" :disabled="busy || saving" @click="$emit('password')">修改密码</component>
      </div>
    </section>

    <div class="account-buttons account-footer">
      <component :is="'button'" class="wb-control is-quiet" type="button" :disabled="busy || saving" @click="$emit('join')">加入项目</component>
      <component :is="'button'" class="wb-control is-quiet is-danger" type="button" :disabled="busy || saving" @click="$emit('logout')">退出登录</component>
    </div>
  </section>
</template>

<script>
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import { currentSessionUid } from '@/services/session.js'
import { mutations, store } from '@/uni_modules/uni-id-pages/common/store.js'

export default {
  components: { MemberAvatar },
  props: { uid: { type: String, required: true }, name: String, busy: Boolean },
  emits: ['join', 'logout', 'password'],
  data() {
    return { loading: true, readError: '', editing: false, nickname: '', saving: false, saveError: '', notice: '' }
  },
  computed: {
    profile() { return store.userInfo?._id === this.uid ? store.userInfo : {} },
    profilePlaceholder() {
      if (this.loading) return '正在读取…'
      return this.readError ? '暂不可用' : '未设置'
    }
  },
  mounted() { this.loadProfile() },
  methods: {
    async loadProfile() {
      const uid = this.uid
      this.loading = true
      this.readError = ''
      try {
        const { result } = await uniCloud.database().collection('uni-id-users').doc(uid)
          .field('username,nickname,avatar_file').get()
        const profile = result?.data?.[0]
        if (currentSessionUid() !== uid) return
        if (!profile) throw new Error('未读取到个人资料')
        this.cacheProfile(uid, { username: profile.username, nickname: profile.nickname, avatar_file: profile.avatar_file })
      } catch (_) {
        this.readError = currentSessionUid() === uid ? '暂时无法读取个人资料，请重试。' : '登录已失效，请重新登录。'
      } finally {
        this.loading = false
      }
    },
    cacheProfile(uid, fields) {
      mutations.setUserInfo({ ...fields, _id: uid }, { cover: store.userInfo?._id !== uid })
    },
    editNickname() {
      this.nickname = this.profile.nickname || ''
      this.notice = ''
      this.editing = true
      this.$nextTick(() => this.$refs.nicknameInput?.focus())
    },
    closeEditor() {
      if (this.saving) return
      this.saveError = ''
      this.editing = false
      this.$nextTick(() => this.$refs.editButton?.focus())
    },
    async saveNickname() {
      const uid = this.uid
      const nickname = this.nickname.trim()
      if (this.busy || this.saving || !this.editing || nickname === (this.profile.nickname || '')) return
      if (nickname.includes('@') || /^\d+$/.test(nickname)) {
        this.saveError = '昵称不能包含 @ 或只使用数字。'
        return
      }
      if (currentSessionUid() !== uid) {
        this.saveError = '登录已失效，请重新登录后再修改。'
        return
      }
      this.saving = true
      this.saveError = ''
      try {
        const { result } = await uniCloud.database().collection('uni-id-users').doc(uid).update({ nickname })
        if (currentSessionUid() !== uid) {
          this.saveError = '登录已失效，请重新登录后再修改。'
          return
        }
        if (result?.updated !== 1) throw new Error('昵称未保存')
        this.cacheProfile(uid, { nickname })
        this.notice = '昵称已更新。'
      } catch (_) {
        this.saveError = currentSessionUid() === uid ? '昵称保存失败，请重试。' : '登录已失效，请重新登录后再修改。'
      } finally {
        this.saving = false
      }
      if (this.notice) this.closeEditor()
    }
  }
}
</script>

<style scoped>
.account-view { display: grid; gap: 16px; width: min(100%, 760px); min-width: 0; padding: 22px 0; }
.account-view h1 { margin: 0 0 4px; font-size: 30px; line-height: 1.2; }
.account-card { border: 1px solid var(--line); border-radius: 12px; background: var(--paper); overflow: hidden; }
.account-heading, .account-row { padding: 14px 20px; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; }
.account-heading { background: var(--raised); }
.account-heading h2 { margin: 0; font-size: 16px; }
.account-row { justify-content: space-between; border-top: 1px solid var(--line); }
.account-row > div { min-width: 0; }
.account-row h3, .nickname-form label { margin: 0; font-size: 14px; font-weight: 650; }
.account-value, .account-meta, .account-error { margin: 3px 0 0; overflow-wrap: anywhere; }
.account-meta { color: var(--muted); font-size: 13px; }
.account-error { color: var(--danger); }
.account-notice { margin: 0; padding: 0 20px 14px; color: var(--accent-strong); }
.nickname-form { display: grid; gap: 7px; width: min(100%, 390px); }
.account-buttons { display: flex; flex-wrap: wrap; gap: 8px; }
.nickname-form .account-buttons { margin-top: 4px; }
.account-footer { justify-content: space-between; }
</style>
