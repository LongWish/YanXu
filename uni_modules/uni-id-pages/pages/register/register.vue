<template>
  <!-- #ifdef H5 -->
  <yanxu-auth title="注册研序">
    <component :is="'form'" class="credentials" autocomplete="on" novalidate @submit.prevent="submitWebRegistration">
      <div v-for="field in fields" :key="field.name" class="auth-field">
        <component :is="'label'" class="credential-label" :for="'register-' + field.name">
          {{ field.label }}<small v-if="field.name === 'nickname'">选填</small>
        </component>
        <component :is="'input'" :id="'register-' + field.name" :name="field.name" class="credential-input"
          :type="field.type" :autocomplete="field.autocomplete" :maxlength="field.maxLength" :required="field.name !== 'nickname'"
          autocapitalize="none" :spellcheck="false" :disabled="submitting" :aria-invalid="!!errors[field.name]"
          :aria-describedby="[field.name === 'password' ? 'register-password-hint' : '', errors[field.name] ? 'register-' + field.name + '-error' : ''].filter(Boolean).join(' ') || undefined"
          :value="form[field.name]" @input="updateField(field.name, $event.target.value)" />
        <p v-if="field.name === 'password'" id="register-password-hint" class="auth-hint">{{ passwordHint }}</p>
        <p v-if="errors[field.name]" :id="'register-' + field.name + '-error'" class="auth-error" role="alert">{{ errors[field.name] }}</p>
      </div>
      <uni-captcha ref="captcha" scene="register" use-uni-id appearance="auth" field-id="register-captcha"
        :model-value="form.captcha" :field-error="errors.captcha" :disabled="submitting" @update:model-value="updateField('captcha', $event)" />
      <uni-id-pages-agreements scope="register" ref="agreements" />
      <p v-if="errors.form" class="auth-error" role="alert">{{ errors.form }}</p>
      <component :is="'button'" class="auth-submit" type="submit" :disabled="submitting" :aria-busy="submitting">
        {{ submitting ? '正在注册…' : '注册' }}
      </component>
    </component>
    <div class="auth-footer">
      <span>已有账号？</span>
      <component :is="'button'" class="auth-link" type="button" :disabled="submitting" @click="toLogin">去登录</component>
    </div>
  </yanxu-auth>
  <!-- #endif -->
  <!-- #ifndef H5 -->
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
  <!-- #endif -->
</template>

<script>
import baseRules from './validator.js'
import mixin from '@/uni_modules/uni-id-pages/common/login-page.mixin.js'
import { currentSessionUid, workbenchUrl } from '@/services/session.js'
// #ifdef H5
import YanxuAuth from '@/components/yanxu-auth/yanxu-auth.vue'
import SchemaValidator from '@/uni_modules/uni-forms/components/uni-forms/validate.js'
import passwordMod from '@/uni_modules/uni-id-pages/common/password.js'
// #endif

const loginPage = 'uni_modules/uni-id-pages/pages/login/login-withpwd'
// #ifdef H5
const fields = [
  { name: 'username', label: '用户名', type: 'text', autocomplete: 'username', maxLength: 32 },
  { name: 'nickname', label: '昵称', type: 'text', autocomplete: 'nickname', maxLength: 100 },
  { name: 'password', label: '密码', type: 'password', autocomplete: 'new-password', maxLength: 16 },
  { name: 'password2', label: '确认密码', type: 'password', autocomplete: 'new-password', maxLength: 16 }
]
// #endif

export default {
  mixins: [mixin],
  // #ifdef H5
  components: { YanxuAuth },
  computed: {
    passwordHint() {
      if (this.config.passwordStrength === 'medium') return '8–16 位，字母、数字、符号至少包含两类。'
      return passwordMod.ERROR.passwordStrengthError[this.config.passwordStrength] || ''
    }
  },
  // #endif
  data() {
    return {
      form: { username: '', nickname: '', password: '', password2: '', captcha: '' },
      // #ifdef H5
      fields,
      errors: {},
      // #endif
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
    // #ifdef H5
    updateField(name, value) {
      this.form[name] = value
      if (value || name !== 'captcha') delete this.errors[name]
      if (name === 'password') delete this.errors.password2
      delete this.errors.form
    },
    submitWebRegistration(event) {
      if (this.submitting) return
      const values = new FormData(event.currentTarget)
      for (const field of this.fields) this.form[field.name] = String(values.get(field.name) || '')
      this.submit()
    },
    async validateWebRegistration() {
      const { username, nickname, password, password2, captcha } = this.form
      const input = { username: username.trim(), nickname: nickname.trim(), password: password.trim(), password2: password2.trim() }
      const errors = await new SchemaValidator(this.rules).validateAll(input)
      this.errors = Object.fromEntries(errors.map(({ key, errorMessage }) => [key, errorMessage]))
      if (captcha.trim().length !== 4) this.errors.captcha = '请输入四位图形验证码'
      return !Object.keys(this.errors).length
    },
    // #endif
    async submit() {
      if (this.submitting) return
      this.submitting = true
      try {
        // #ifdef H5
        if (!await this.validateWebRegistration()) return
        // #endif
        // #ifndef H5
        const valid = await this.$refs.form.validate().then(() => true, () => false)
        if (!valid) return
        if (this.form.captcha.trim().length !== 4) {
          this.$refs.captcha.focusCaptchaInput = true
          uni.showToast({ title: '请输入四位图形验证码', icon: 'none' })
          return
        }
        // #endif
        if (this.needAgreements && !this.agree) {
          this.$refs.agreements.popup(() => this.submit())
          return
        }
        const { username, nickname, password, captcha } = this.form
        const payload = { username: username.trim(), password: password.trim(), captcha: captcha.trim() }
        if (nickname.trim()) payload.nickname = nickname.trim()
        const auth = uniCloud.importObject('uni-id-co', { customUI: true })
        const result = await auth.registerUser(payload)
        if (result.errCode || !result.newToken?.token) {
          throw Object.assign(new Error(result.errMsg || '注册未完成，请重试'), { errCode: result.errCode })
        }
        this.loginSuccess({ ...result, toastText: '注册成功', returnToWorkbench: true })
      } catch (error) {
        // #ifdef H5
        const code = String(error.errCode || '')
        let field = 'form'
        if (code === 'uni-id-account-exists' || code === 'uni-id-invalid-username') field = 'username'
        if (code === 'uni-id-invalid-nickname') field = 'nickname'
        if (code.startsWith('uni-id-invalid-password')) field = 'password'
        if (code.includes('captcha')) field = 'captcha'
        this.form.captcha = ''
        this.$refs.captcha?.getImageCaptcha(false)
        this.errors = { [field]: error.errMsg || error.message || '注册失败，请重试' }
        // #endif
        // #ifndef H5
        uni.showToast({ title: error.errMsg || error.message || '注册失败，请重试', icon: 'none' })
        this.$refs.captcha.getImageCaptcha()
        // #endif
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
/* #ifndef H5 */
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
/* #endif */
</style>
