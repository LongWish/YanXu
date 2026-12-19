<template>
  <view class="avatar-stack">
    <member-avatar v-for="member in visible" :key="member.uid || member.nickname || member.name" class="stack-item"
      :src="member.avatar || member.src" :name="member.nickname || member.name" :size="size" :role="member.role" />
    <view v-if="rest" class="stack-item overflow" :style="overflowStyle">+{{ rest }}</view>
  </view>
</template>

<script>
import MemberAvatar from './member-avatar.vue'

export default {
  components: { MemberAvatar },
  props: {
    members: { type: Array, default: () => [] },
    max: { type: Number, default: 4 },
    size: { type: Number, default: 28 }
  },
  computed: {
    visible() { return this.members.slice(0, this.max) },
    rest() { return Math.max(0, this.members.length - this.max) },
    overflowStyle() {
      return {
        width: this.size + 'px',
        height: this.size + 'px',
        fontSize: Math.round(this.size * 0.4) + 'px'
      }
    }
  }
}
</script>

<style scoped>
.avatar-stack {
  display: inline-flex;
  align-items: center;
  flex-wrap: nowrap;
}
.stack-item {
  margin-left: -9px;
  border: 2px solid #fff;
  border-radius: 50%;
}
.stack-item:first-child { margin-left: 0; }
.overflow {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  background: #e4f4ea;
  color: #21784d;
  font-weight: 700;
  line-height: 1;
  border: 2px solid #fff;
  border-radius: 50%;
}
</style>
