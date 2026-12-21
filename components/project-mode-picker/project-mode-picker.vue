<template>
  <div class="mode-picker">
    <div class="mode-grid" role="group" aria-label="项目模式">
      <component :is="'button'" v-for="mode in modes" :key="mode.id" type="button" class="mode-card"
        :class="'mode-' + mode.id" :aria-pressed="mode.id === modelValue" :disabled="disabled"
        @click="$emit('update:modelValue', mode.id)">
        <span class="mode-art" aria-hidden="true">
          <i class="mode-orbit"></i>
          <uni-icons class="mode-icon" :type="mode.icon" :size="44" color="var(--accent-strong)" />
        </span>
        <strong>{{ mode.title }}</strong>
        <span class="mode-description">{{ mode.intro }}</span>
        <span v-if="mode.id === modelValue" class="mode-check" aria-hidden="true">✓</span>
      </component>
    </div>
  </div>
</template>

<script>
import { workflowPresets, customProjectMode } from '@/services/project.js'

const presentations = {
  strict: { icon: 'staff-filled', intro: '适合分工细、交付要求明确的小组。一起把每一步做扎实，最后从容交卷。' },
  automatic: { icon: 'paperplane-filled', intro: '适合节奏紧凑、需要接力的协作。让伙伴顺畅接手，把精力留给手上的事。' },
  personal: { icon: 'calendar-filled', intro: '把学习、研究或生活里的大目标拆成几件小事，按自己的节奏慢慢完成。' },
  custom: { icon: 'gear-filled', intro: '每个小组都有自己的节奏。按这次合作的需要，搭一套顺手的工作方式。' }
}
const modes = [...workflowPresets, customProjectMode].map(({ id, title }) => ({ id, title, ...presentations[id] }))

export default {
  props: { modelValue: String, disabled: Boolean },
  emits: ['update:modelValue'],
  data() { return { modes } }
}
</script>

<style scoped>
.mode-picker { margin-top: 24px; }
.mode-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: clamp(12px, 1.4vw, 20px); }
.mode-card {
  display: grid; grid-template-rows: auto auto 1fr; align-items: start; justify-items: center; gap: 10px;
  position: relative; min-height: 272px; min-width: 0; padding: 21px 17px 24px; border: 1px solid var(--accent-border);
  border-radius: 16px; background: linear-gradient(155deg, var(--paper), var(--raised)); color: var(--ink);
  text-align: center; font: inherit; cursor: pointer; white-space: normal; overflow-wrap: anywhere;
  transition: transform .18s ease, background .18s ease, border-color .18s ease, box-shadow .18s ease;
}
.mode-card:hover:not(:disabled) { transform: translateY(-3px); border-color: var(--accent-line); }
.mode-card[aria-pressed="true"] {
  border-color: var(--accent);
  background: radial-gradient(ellipse at 50% 12%, var(--glow), transparent 70%), linear-gradient(145deg, var(--soft), var(--paper));
  box-shadow: 0 0 0 2px var(--tint), 0 8px 25px var(--canvas-float-shadow);
}
.mode-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
.mode-card strong { font-size: 19px; line-height: 1.4; }
.mode-description { max-width: 17em; color: var(--muted); font-size: 14px; line-height: 1.7; text-wrap: balance; }
.mode-art {
  position: relative; display: grid; place-items: center; width: 174px; max-width: 100%; height: 128px;
  color: var(--accent-strong); background: radial-gradient(ellipse at center, var(--glow), transparent 70%);
}
.mode-icon {
  display: grid; place-items: center; width: 74px; height: 74px; border: 1px solid var(--accent-border);
  border-radius: 21px; background: linear-gradient(145deg, var(--paper), var(--soft)); box-shadow: 0 8px 22px var(--canvas-float-shadow);
  transform: rotate(-7deg); transition: transform .22s ease;
}
.mode-card:hover .mode-icon, .mode-card[aria-pressed="true"] .mode-icon { transform: translateY(-3px) rotate(0); }
.mode-orbit { position: absolute; inset: 39px 7px; border: 1px solid var(--accent-line); border-radius: 50%; transform: rotate(-23deg); }
.mode-orbit::after {
  content: ''; position: absolute; right: 11%; top: 11%; width: 5px; height: 5px; border-radius: 50%;
  background: var(--accent); box-shadow: 0 0 10px var(--accent);
}
.mode-automatic .mode-orbit { transform: rotate(-12deg) scaleY(.86); }
.mode-personal .mode-orbit { transform: rotate(26deg) scaleX(.9); }
.mode-custom .mode-orbit { transform: rotate(-35deg) scaleX(.89); }
.mode-check {
  position: absolute; top: 13px; right: 13px; display: grid; place-items: center; border-radius: 50%;
  width: 26px; height: 26px; background: var(--accent); color: var(--on-accent);
}
@media (max-width: 850px) {
  .mode-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .mode-card { min-height: 216px; padding: 12px 10px 15px; }
  .mode-art { height: 96px; }
  .mode-orbit { inset: 27px 7px; }
}
@media (prefers-reduced-motion: reduce) {
  .mode-card, .mode-icon { transition: none; }
  .mode-card:hover:not(:disabled), .mode-card:hover .mode-icon, .mode-card[aria-pressed="true"] .mode-icon { transform: none; }
}
</style>
