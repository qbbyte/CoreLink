<script setup lang="ts">
import { ref } from "vue";

const active = ref("sessions");

const items = [
  { key: "sessions", label: "会话", icon: "M2 4.5h12M2 9.5h12M2 14.5h8" },
  { key: "files", label: "文件", icon: "M2 4.5h4l1.5 2H14v8H2z" },
  { key: "transfer", label: "传输", icon: "M8 2v8m0 0l-3-3m3 3l3-3M3 14h10" },
  { key: "settings", label: "设置", icon: "M8 10a2 2 0 100-4 2 2 0 000 4zM8 1.5l1 1.8 2-.4.4 2 1.8 1-1.2 1.6 1.2 1.6-1.8 1-.4 2-2-.4-1 1.8-1-1.8-2 .4-.4-2-1.8-1 1.2-1.6L2.8 6l1.8-1 .4-2 2 .4z" },
];
</script>

<template>
  <aside class="activity-bar glass-pane-left">
    <button
      v-for="it in items"
      :key="it.key"
      class="act-btn"
      :class="{ 'act-active': active === it.key }"
      :title="it.label"
      @click="active = it.key"
    >
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round">
        <path :d="it.icon" />
      </svg>
    </button>
    <div class="spacer"></div>
    <button class="act-btn" title="连接">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
        <path d="M5.5 10.5l5-5M5 3.5L3.5 5a4 4 0 000 5.5M11 12.5L12.5 11a4 4 0 000-5.5" />
      </svg>
    </button>
  </aside>
</template>

<style scoped>
.activity-bar {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding-top: var(--s-2);
  padding-bottom: var(--s-2);
  background: var(--glass-bg);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  border-right: 1px solid var(--c-border-subtle);
}

.act-btn {
  position: relative;
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-sm);
  color: var(--c-text-tertiary);
  transition: color var(--dur-fast), background var(--dur-fast);
}
.act-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.act-active {
  color: var(--c-accent);
  background: var(--c-accent-soft);
}
.act-active::before {
  content: "";
  position: absolute;
  left: -8px;
  top: 8px;
  bottom: 8px;
  width: 2px;
  border-radius: 1px;
  background: var(--c-accent);
}
.spacer {
  flex: 1 1 auto;
}
</style>
