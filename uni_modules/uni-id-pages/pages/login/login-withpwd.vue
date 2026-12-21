<!-- 账号密码登录页 -->
<template>
	<!-- #ifdef H5 -->
	<yanxu-auth title="登录研序">
		<component :is="'form'" class="credentials" autocomplete="on" novalidate @submit.prevent="submitWebCredentials">
			<div class="auth-field">
				<component :is="'label'" class="credential-label" for="yanxu-login-username">账号</component>
				<component :is="'input'" class="credential-input" ref="loginUsername" id="yanxu-login-username" name="username" type="text"
					autocomplete="username" autocapitalize="none" :spellcheck="false" placeholder="输入用户名" required :disabled="submitting"
					:aria-invalid="errorField === 'username'" :aria-describedby="errorField === 'username' ? 'login-account-error' : undefined"
					:value="username" @input="username = $event.target.value; clearError('username')" />
				<p v-if="errorField === 'username'" id="login-account-error" class="auth-error" role="alert">{{ errorText }}</p>
			</div>
			<div class="auth-field">
				<component :is="'label'" class="credential-label" for="yanxu-login-password">密码</component>
				<component :is="'input'" class="credential-input" ref="loginPassword" id="yanxu-login-password" name="password" type="password"
					autocomplete="current-password" placeholder="输入密码" required :disabled="submitting"
					:aria-invalid="errorField === 'password'" :aria-describedby="errorField === 'password' ? 'login-password-error' : undefined"
					:value="password" @input="password = $event.target.value; clearError('password')" />
				<p v-if="errorField === 'password'" id="login-password-error" class="auth-error" role="alert">{{ errorText }}</p>
			</div>
			<uni-captcha v-if="needCaptcha" use-uni-id focus ref="captcha" scene="login-by-pwd" appearance="auth" field-id="login-captcha"
				:model-value="captcha" :field-error="errorField === 'captcha' ? errorText : ''" :disabled="submitting"
				@update:model-value="updateCaptcha" />
			<uni-id-pages-agreements scope="login" ref="agreements"></uni-id-pages-agreements>
			<p v-if="errorField === 'form'" class="auth-error" role="alert">{{ errorText }}</p>
			<component :is="'button'" class="auth-submit" type="submit" :disabled="submitting" :aria-busy="submitting">
				{{ submitting ? '正在登录…' : '登录' }}
			</component>
		</component>
		<div v-if="config.showRegistration || config.showPasswordRecovery" class="auth-footer">
			<template v-if="config.showRegistration">
				<span>还没有账号？</span>
				<component :is="'button'" class="auth-link" type="button" :disabled="submitting" @click="toRegister">{{ config.isAdmin ? '注册管理员账号' : '注册账号' }}</component>
			</template>
			<component :is="'button'" v-if="config.showPasswordRecovery && !config.isAdmin" class="auth-link" type="button"
				:disabled="submitting" @click="toRetrievePwd">找回密码</component>
		</div>
		<uni-id-pages-fab-login ref="uniFabLogin"></uni-id-pages-fab-login>
	</yanxu-auth>
	<!-- #endif -->
	<!-- #ifndef H5 -->
	<view class="uni-content">
		<text class="title title-box">登录研序</text>
		<uni-forms>
			<uni-forms-item name="username">
				<uni-easyinput :focus="focusUsername" @blur="focusUsername = false" class="input-box"
					:inputBorder="false" v-model="username" placeholder="请输入手机号/用户名/邮箱" trim="all" />
			</uni-forms-item>
			<uni-forms-item name="password">
				<uni-easyinput :focus="focusPassword" @blur="focusPassword = false" class="input-box" clearable
					type="password" :inputBorder="false" v-model="password" placeholder="请输入密码" trim="both" />
			</uni-forms-item>
		</uni-forms>
		<uni-captcha v-if="needCaptcha" use-uni-id focus ref="captcha" scene="login-by-pwd" v-model="captcha" />
		<uni-id-pages-agreements scope="login" ref="agreements"></uni-id-pages-agreements>
		<button class="uni-btn" type="primary" :disabled="submitting" :loading="submitting" @click="pwdLogin">登录</button>
		<!-- 忘记密码 -->
		<view v-if="config.showRegistration || config.showPasswordRecovery" class="link-box">
			<view v-if="config.showPasswordRecovery && !config.isAdmin">
				<text class="forget">忘记了？</text>
				<text class="link" @click="toRetrievePwd">找回密码</text>
			</view>
			<text v-if="config.showRegistration" class="link" @click="toRegister">{{config.isAdmin ? '注册管理员账号': '注册账号'}}</text>
		</view>
		<!-- 悬浮登录方式组件 -->
		<uni-id-pages-fab-login ref="uniFabLogin"></uni-id-pages-fab-login>
	</view>
	<!-- #endif -->
</template>

<script>
	import mixin from '@/uni_modules/uni-id-pages/common/login-page.mixin.js';
	import { currentSessionUid, workbenchUrl } from '@/services/session.js'
	// #ifdef H5
	import YanxuAuth from '@/components/yanxu-auth/yanxu-auth.vue'
	// #endif
	const uniIdCo = uniCloud.importObject("uni-id-co", {
		customUI: true
	})
	export default {
		mixins: [mixin],
		// #ifdef H5
		components: { YanxuAuth },
		// #endif
		data() {
			return {
				"password": "",
				"username": "",
				"captcha": "",
				"needCaptcha": false,
				"submitting": false,
				"focusUsername": false,
				"focusPassword": false,
				errorField: '',
				errorText: ''
			}
		},
		onShow() {
			if (currentSessionUid()) uni.reLaunch({ url: workbenchUrl })
		},
		methods: {
			clearError(field) {
				if ([field, 'form'].includes(this.errorField) || (field === 'username' && this.errorField === 'password')) {
					this.errorField = ''
					this.errorText = ''
				}
			},
			updateCaptcha(value) {
				this.captcha = value
				if (value) this.clearError('captcha')
			},
			showError(field, message) {
				this.errorField = field
				this.errorText = message
				// #ifndef H5
				uni.showToast({ title: message, icon: 'none' })
				// #endif
			},
			// #ifdef H5
			submitWebCredentials(event) {
				const form = new FormData(event.currentTarget)
				this.username = String(form.get('username') || '').trim()
				this.password = String(form.get('password') || '')
				this.pwdLogin()
			},
			// #endif
			// 页面跳转，找回密码
			toRetrievePwd() {
				let url = '/uni_modules/uni-id-pages/pages/retrieve/retrieve'
				//如果刚好用户名输入框的值为手机号码，就把它传到retrieve页面，根据该手机号找回密码
				if (/^1\d{10}$/.test(this.username)) {
					url += `?phoneNumber=${this.username}`
				}
				uni.navigateTo({
					url
				})
			},
			/**
			 * 密码登录
			 */
			pwdLogin() {
				if (this.submitting) return
				if (!this.username.trim()) {
					this.focusUsername = true
					// #ifdef H5
					this.$refs.loginUsername?.focus()
					// #endif
					return this.showError('username', '请输入账号')
				}
				if (!this.password.length) {
					this.focusPassword = true
					// #ifdef H5
					this.$refs.loginPassword?.focus()
					// #endif
					return this.showError('password', '请输入密码')
				}
				if (this.needCaptcha && this.captcha.trim().length !== 4) {
					this.$refs.captcha.focusCaptchaInput = true
					return this.showError('captcha', '请输入四位图形验证码')
				}

				if (this.needAgreements && !this.agree) {
					return this.$refs.agreements.popup(this.pwdLogin)
				}

				let data = {
					"password": this.password,
					"captcha": this.captcha.trim()
				}

				if (/^1\d{10}$/.test(this.username)) {
					data.mobile = this.username
				} else if (/@/.test(this.username)) {
					data.email = this.username
				} else {
					data.username = this.username
				}

				this.errorField = ''
				this.errorText = ''
				this.submitting = true
				uniIdCo.login(data).then(e => {
					if (e.errCode) throw e
					this.loginSuccess({ ...e, returnToWorkbench: true })
				}).catch(e => {
					const code = String(e.errCode || '')
					if (e.errCode === 'uni-id-captcha-required' && !this.needCaptcha) {
						this.needCaptcha = true
						this.showError('captcha', '请填写图形验证码后登录')
						return
					}
					if (this.needCaptcha) {
						this.captcha = ''
						this.$refs.captcha?.getImageCaptcha(false)
					}
					if (['uni-id-password-error', 'uni-id-account-not-exists', 'uni-id-account-not-exists-in-current-app'].includes(code)) {
						this.showError('password', '账号或密码不正确，请检查后重试')
					} else {
						const field = code.includes('captcha') ? 'captcha' : 'form'
						this.showError(field, e.errMsg || e.message || '登录失败，请重试')
					}
				}).finally(() => {
					this.submitting = false
				})
			},
			/* 前往注册 */
			toRegister() {
				const page = this.config.isAdmin ? 'register-admin' : 'register'
				const redirect = this.uniIdRedirectUrl
					? '?uniIdRedirectUrl=' + encodeURIComponent(this.uniIdRedirectUrl)
					: ''
				uni.navigateTo({ url: '/uni_modules/uni-id-pages/pages/register/' + page + redirect })
			}
		}
	}
</script>

<style lang="scss" scoped>
	/* #ifndef H5 */
	@import "@/uni_modules/uni-id-pages/common/login-page.scss";

	@media screen and (min-width: 690px) {
		.uni-content {
			height: auto;
		}
	}

	.forget {
		font-size: 12px;
		color: #8a8f8b;
	}

	.link-box {
		/* #ifndef APP-NVUE */
		display: flex;
		/* #endif */
		flex-direction: row;
		justify-content: space-between;
		margin-top: 20px;
	}

	.link {
		font-size: 12px;
	}
@import "@/styles/yanxu-auth.scss";
	/* #endif */
</style>
