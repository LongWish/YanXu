<!-- 账号密码登录页 -->
<template>
	<view class="uni-content">
		<!-- 顶部文字 -->
		<text class="title title-box">登录研序</text>
		<!-- #ifdef H5 -->
		<component :is="'form'" class="credentials" autocomplete="on" novalidate @submit.prevent="submitWebCredentials">
			<component :is="'label'" class="credential-label" for="yanxu-login-username">账号</component>
			<component :is="'input'" class="credential-input" ref="loginUsername" id="yanxu-login-username" name="username" type="text"
				autocomplete="username" autocapitalize="none" :spellcheck="false" placeholder="手机号、用户名或邮箱"
				:value="username" @input="username = $event.target.value" />
			<component :is="'label'" class="credential-label" for="yanxu-login-password">密码</component>
			<component :is="'input'" class="credential-input" ref="loginPassword" id="yanxu-login-password" name="password" type="password"
				autocomplete="current-password" placeholder="请输入密码" :value="password" @input="password = $event.target.value" />
			<uni-captcha v-if="needCaptcha" use-uni-id focus ref="captcha" scene="login-by-pwd" v-model="captcha" />
			<uni-id-pages-agreements scope="login" ref="agreements"></uni-id-pages-agreements>
			<component :is="'button'" class="uni-btn" type="submit" :disabled="submitting" :aria-busy="submitting">
				{{ submitting ? '正在登录…' : '登录' }}
			</component>
		</component>
		<!-- #endif -->
		<!-- #ifndef H5 -->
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
		<!-- #endif -->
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
</template>

<script>
	import mixin from '@/uni_modules/uni-id-pages/common/login-page.mixin.js';
	import { currentSessionUid, workbenchUrl } from '@/services/session.js'
	const uniIdCo = uniCloud.importObject("uni-id-co", {
		errorOptions: {
			type: 'toast'
		}
	})
	export default {
		mixins: [mixin],
		data() {
			return {
				"password": "",
				"username": "",
				"captcha": "",
				"needCaptcha": false,
				"submitting": false,
				"focusUsername": false,
				"focusPassword": false
			}
		},
		onShow() {
			if (currentSessionUid()) uni.reLaunch({ url: workbenchUrl })
		},
		methods: {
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
				if (!this.password.length) {
					this.focusPassword = true
					// #ifdef H5
					this.$refs.loginPassword?.focus()
					// #endif
					return uni.showToast({
						title: '请输入密码',
						icon: 'none',
						duration: 3000
					});
				}
				if (!this.username.length) {
					this.focusUsername = true
					// #ifdef H5
					this.$refs.loginUsername?.focus()
					// #endif
					return uni.showToast({
						title: '请输入手机号/用户名/邮箱',
						icon: 'none',
						duration: 3000
					});
				}
				if (this.needCaptcha && this.captcha.length != 4) {
					this.$refs.captcha.focusCaptchaInput = true
					return uni.showToast({
						title: '请输入验证码',
						icon: 'none',
						duration: 3000
					});
				}

				if (this.needAgreements && !this.agree) {
					return this.$refs.agreements.popup(this.pwdLogin)
				}

				let data = {
					"password": this.password,
					"captcha": this.captcha
				}

				if (/^1\d{10}$/.test(this.username)) {
					data.mobile = this.username
				} else if (/@/.test(this.username)) {
					data.email = this.username
				} else {
					data.username = this.username
				}

				this.submitting = true
				uniIdCo.login(data).then(e => {
					this.loginSuccess({ ...e, returnToWorkbench: true })
				}).catch(e => {
					if (e.errCode === 'uni-id-captcha-required' && !this.needCaptcha) {
						this.needCaptcha = true
					} else if (this.needCaptcha) {
						//登录失败，自动重新获取验证码
						this.$refs.captcha.getImageCaptcha()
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

	/* #ifdef H5 */
	.credentials { display: grid; gap: 8px; }
	.credentials .credential-label { color: #40544e; font-size: 13px; font-weight: 650; }
	.credentials .credential-input {
		width: 100%; min-height: 44px; padding: 8px 11px; border: 1px solid #cddbd1;
		border-radius: 8px; color: #172622; background: #f5faf6; font: inherit;
	}
	.credentials .uni-btn { width: 100%; margin: 4px 0 0; border: 0; color: white; font-size: 15px; font-weight: 660; }
	/* #endif */

	.link {
		font-size: 12px;
	}
@import "@/styles/yanxu-auth.scss";
</style>
