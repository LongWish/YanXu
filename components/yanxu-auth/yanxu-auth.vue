<template>
  <main class="yx-auth" :data-theme="theme" :class="{ 'motion-paused': !motion }">
    <div class="auth-layout">
      <section class="auth-showcase" aria-label="研序项目协作">
        <div class="auth-brand"><i aria-hidden="true"></i><span>研序</span></div>
        <div class="auth-story">
          <h2>从分工到交付</h2>
          <p>在工作台安排任务、跟进进度、提交成果。</p>
          <div class="auth-graph" aria-hidden="true">
            <span class="auth-node auth-node-start">整理数据</span>
            <i class="auth-branch auth-branch-out"></i>
            <span class="auth-node auth-node-top">绘制图表</span>
            <span class="auth-node auth-node-bottom">核对结果</span>
            <i class="auth-branch auth-branch-in"></i>
            <span class="auth-node auth-node-finish">提交汇报</span>
          </div>
        </div>
      </section>
      <section class="auth-card" aria-labelledby="yanxu-auth-title">
        <h1 id="yanxu-auth-title">{{ title }}</h1>
        <slot />
      </section>
    </div>
  </main>
</template>

<script>
import '@/styles/yanxu-theme.css'
import '@/styles/yanxu-auth-web.css'
import { savedMotion, savedThemeIndex, themes } from '@/services/appearance.js'

export default {
  props: { title: { type: String, required: true } },
  data() {
    return { theme: themes[savedThemeIndex()].id, motion: savedMotion() }
  }
}
</script>
