<template>
  <view class="uni-content">
    <text class="title title-box">注册研序</text>
    <uni-forms ref="form" :model="form" :rules="rules" validate-trigger="submit" err-show-type="toast">
      <uni-forms-item name="username">
        <uni-easyinput v-model="form.username" class="input-box" placeholder="用户名" :input-border="false" trim="both" />
      </uni-forms-item>
      <uni-forms-item name="nickname">
        <uni-easyinput v-model="form.nickname" class="input-box" placeholder="昵称（选填）" maxlength="100" :input-border="false" trim="both" />
      </uni-forms-item>
      <uni-forms-item name="password">
        <uni-easyinput v-model="form.password" class="input-box" type="password" placeholder="密码（8–16 位，至少两类字符）" maxlength="16" :input-border="false" trim="both" />
      </uni-forms-item>
      <uni-forms-item name="password2">
        <uni-easyinput v-model="form.password2" class="input-box" type="password" placeholder="再次输入密码" maxlength="16" :input-border="false" trim="both" />
      </uni-forms-item>
      <uni-forms-item>
        <uni-captcha ref="captcha" scene="register" use-uni-id v-model="form.captcha" />
      </uni-forms-item>
    </uni-forms>
    <uni-id-pages-agreements scope="register" ref="agreements" />
    <button class="uni-btn" type="primary" :loading="submitting" :disabled="submitting" @click="submit">注册</button>
    <button class="back-to-login" :disabled="submitting" @click="toLogin">已有账号，去登录</button>
  </view>
</template>

<script>
import baseRules from './validator.js'
import mixin from '@/uni_modules/uni-id-pages/common/login-page.mixin.js'
import { currentSessionUid, workbenchUrl } from '@/services/session.js'

const loginPage = 'uni_modules/uni-id-pages/pages/login/login-withpwd'

export default {
  mixins: [mixin],
  data() {
    return {
      form: { username: '', nickname: '', password: '', password2: '', captcha: '' },
      rules: {
        username: baseRules.username,
        password: baseRules.password,
        password2: baseRules.password2,
        nickname: {
          rules: [{ validateFunction(rule, nickname, data, done) {
            if (nickname && (nickname.includes('@') || /^\d+$/.test(nickname))) {
              done('昵称不能包含 @ 或只使用数字')
            }
            return true
          } }]
        }
      },
      submitting: false
    }
  },
  onShow() {
    if (currentSessionUid()) uni.reLaunch({ url: workbenchUrl })
  },
  methods: {
    async submit() {
      if (this.submitting) return
      this.submitting = true
      try {
        const valid = await this.$refs.form.validate().then(() => true, () => false)
        if (!valid) return
        const { username, nickname, password, captcha } = this.form
        if (captcha.trim().length !== 4) {
          this.$refs.captcha.focusCaptchaInput = true
          uni.showToast({ title: '请输入四位图形验证码', icon: 'none' })
          return
        }
        if (this.needAgreements && !this.agree) {
          this.$refs.agreements.popup(() => this.submit())
          return
        }
        const payload = { username: username.trim(), password, captcha: captcha.trim() }
        if (nickname.trim()) payload.nickname = nickname.trim()
        const auth = uniCloud.importObject('uni-id-co', { customUI: true })
        const result = await auth.registerUser(payload)
        if (result.errCode || !result.newToken?.token) {
          throw new Error(result.errMsg || '注册未完成，请重试')
        }
        this.loginSuccess({ ...result, toastText: '注册成功', returnToWorkbench: true })
      } catch (error) {
        uni.showToast({ title: error.errMsg || error.message || '注册失败，请重试', icon: 'none' })
        this.$refs.captcha.getImageCaptcha()
      } finally {
        this.submitting = false
      }
    },
    toLogin() {
      const pages = getCurrentPages()
      if (pages[pages.length - 2]?.route === loginPage) {
        uni.navigateBack()
        return
      }
      const redirect = this.uniIdRedirectUrl
        ? '?uniIdRedirectUrl=' + encodeURIComponent(this.uniIdRedirectUrl)
        : ''
      uni.redirectTo({ url: '/' + loginPage + redirect })
    }
  }
}
</script>

<style scoped lang="scss">
@import "@/uni_modules/uni-id-pages/common/login-page.scss";

.uni-content {
  height: auto;
  max-height: none;
  padding-bottom: 28px;
}

.back-to-login {
  margin-top: 12px;
  font-size: 14px;
}
@import "@/styles/yanxu-auth.scss";
</style>
