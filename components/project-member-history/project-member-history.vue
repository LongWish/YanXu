<template>
  <section class="member-history" aria-label="离组管理">
    <div v-if="notice" class="history-notice">
      <p role="status">{{ notice.text }}</p>
      <component :is="'button'" v-if="recentlyAllowed && !open" type="button" class="wb-control" :disabled="busy"
        @click="$emit('set-rejoin', recentlyAllowed, false)">撤销允许</component>
    </div>
    <section v-if="blocked.length" class="blocked-list">
      <h3>禁止重新加入</h3>
      <div v-for="item in blocked" :key="item.uid" class="history-row">
        <div class="history-person">
          <member-avatar :src="item.avatar" :name="item.nickname" :size="26" />
          <div><strong>{{ item.nickname }}</strong><small>已移出{{ departureTime(item) }}</small></div>
        </div>
        <component :is="'button'" type="button" class="wb-control" :disabled="busy"
          @click="$emit('set-rejoin', item, true)">允许重新加入</component>
      </div>
    </section>
    <div v-if="history.length" class="history-archive">
      <component :is="'button'" type="button" class="wb-control history-trigger" :aria-expanded="open" @click="open = !open">
        离组记录 · {{ history.length }} 人<i class="wb-chevron" aria-hidden="true"></i>
      </component>
      <div v-if="open" aria-label="离组记录">
        <div v-for="item in history" :key="item.uid" class="history-row">
          <div class="history-person">
            <member-avatar :src="item.avatar" :name="item.nickname" :size="26" />
            <div><strong>{{ item.nickname }}</strong>
              <small>{{ item.status === 'removed' ? '已允许重新加入' : '主动离组' }}{{ departureTime(item) }}</small>
            </div>
          </div>
          <component :is="'button'" v-if="item.status === 'removed'" type="button" class="wb-control" :disabled="busy"
            @click="$emit('set-rejoin', item, false)">撤销允许</component>
        </div>
      </div>
    </div>
  </section>
</template>

<script>
import MemberAvatar from '@/components/member-avatar/member-avatar.vue'
import { formatTime } from '@/services/project.js'

export default {
  components: { MemberAvatar },
  props: { members: { type: Array, required: true }, notice: Object, busy: Boolean },
  emits: ['set-rejoin'],
  data() { return { open: false } },
  computed: {
    blocked() { return this.members.filter(item => item.status === 'removed' && !item.rejoinAllowed) },
    history() { return this.members.filter(item => item.status === 'left' || item.rejoinAllowed) },
    recentlyAllowed() {
      return this.notice?.allowed ? this.history.find(item => item.uid === this.notice.uid && item.rejoinAllowed) : null
    }
  },
  methods: {
    departureTime(item) { return item.lastDeparture?.at ? ' · ' + formatTime(item.lastDeparture.at) : '' }
  }
}
</script>

<style scoped>
.member-history { display: grid; gap: 12px; margin-top: 14px; padding-top: 13px; border-top: 1px solid var(--line); }
.history-notice, .history-row {
  display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px;
  padding: 9px 11px; border: 1px solid var(--line); border-radius: 8px; background: var(--raised);
}
.history-notice { background: var(--soft); border-color: var(--accent-border); font-size: 13px; }
.history-row { margin-top: 6px; }
.history-person { display: flex; align-items: center; gap: 8px; min-width: 0; overflow-wrap: anywhere; }
.history-person small { display: block; color: var(--muted); font-size: 11px; }
.blocked-list h3 { font-size: 14px; }
.history-trigger { gap: 12px; }
</style>
