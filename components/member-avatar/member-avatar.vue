<template>
  <view class="member-avatar" :class="[roleClass, { themed: tone === 'workbench' }]" :style="rootStyle" :aria-label="label">
    <image v-if="url && !failed" class="img" :src="url" mode="aspectFill" @error="failed = true" />
    <text v-else class="initial">{{ initial }}</text>
  </view>
</template>

<script>
const palette = ['#2f9e68', '#3b82c4', '#e08a1e', '#8b5cf6', '#0e7490', '#84cc16', '#e2604d', '#64748b']

export default {
  props: {
    // uni-id 的 avatar_file 是对象，avatar 可能是字符串；这里统一兼容。
    src: { type: [String, Object], default: '' },
    name: { type: String, default: '' },
    size: { type: Number, default: 32 },
    tone: { type: String, default: '' },
    role: { type: String, default: '' } // owner | admin | member
  },
  data() {
    return { failed: false }
  },
  computed: {
    url() {
      const value = this.src
      if (!value) return ''
      if (typeof value === 'string') return value
      if (typeof value === 'object') return value.url || value.fileID || ''
      return ''
    },
    initial() {
      const name = (this.name || '').trim()
      return Array.from(name)[0]?.toLocaleUpperCase() || '研'
    },
    label() {
      return (this.name || '成员') + '的头像'
    },
    roleClass() {
      return this.role ? 'role-' + this.role : ''
    },
    background() {
      let hash = 0
      const source = this.name || '研序'
      for (const ch of source) hash = (hash * 31 + ch.codePointAt(0)) >>> 0
      return palette[hash % palette.length]
    },
    rootStyle() {
      return {
        width: this.size + 'px',
        height: this.size + 'px',
        background: this.tone === 'workbench' ? 'var(--soft)' : this.background,
        fontSize: Math.round(this.size * 0.42) + 'px'
      }
    }
  },
  watch: {
    url() { this.failed = false }
  }
}
</script>

<style scoped>
.member-avatar {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  box-sizing: border-box;
  overflow: hidden;
  border-radius: 50%;
  color: #fff;
  font-weight: 700;
  line-height: 1;
  vertical-align: middle;
}
.themed { border: 1px solid var(--accent-border); }
.themed .initial { color: var(--accent-strong); }
.img {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
}
.initial {
  color: #fff;
  user-select: none;
}
/* 角色描边：组长金色、管理员蓝、成员轻灰，方便多人协作时一眼区分权限。 */
.role-owner { box-shadow: 0 0 0 2px #e0a45a; }
.role-admin { box-shadow: 0 0 0 2px #3b82c4; }
.role-member { box-shadow: 0 0 0 1px #c9ddd0; }
</style>
