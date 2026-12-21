<template>
  <view class="workbench-loading" role="status" aria-live="polite">
    <text class="workbench-loading-label">{{ label }}</text>
    <view class="workbench-loading-track" aria-hidden="true"><view /></view>
  </view>
</template>

<script>
export default {
  props: { label: { type: String, required: true } }
}
</script>

<style scoped>
.workbench-loading {
  position: absolute;
  inset: auto 0 0;
  z-index: 3;
  pointer-events: none;
  opacity: 0;
  animation: show-progress .15s .15s ease-out forwards;
}
.workbench-loading-label {
  position: absolute;
  right: 0;
  top: 8px;
  padding: 3px 8px;
  border: 1px solid var(--line);
  border-radius: 7px;
  background: var(--paper);
  color: var(--muted);
  font-size: 12px;
}
.workbench-loading-track { height: 2px; overflow: hidden; background: var(--progress-track); }
.workbench-loading-track > * {
  width: 25%;
  height: 100%;
  background: var(--accent);
  animation: move-progress 1.25s .15s ease-in-out infinite;
}
@keyframes show-progress { to { opacity: 1; } }
@keyframes move-progress { from { transform: translateX(-100%); } to { transform: translateX(400%); } }
@media (prefers-reduced-motion: reduce) {
  .workbench-loading-track > * { animation: none; width: 100%; }
}
</style>
