<script setup lang="ts">
import { ref, markRaw } from "vue";
import { Server, Folder, ArrowDownUp, Settings, Link } from "lucide-vue-next";

const active = ref("sessions");

const items = [
  { key: "sessions", label: "会话", icon: markRaw(Server) },
  { key: "files", label: "文件", icon: markRaw(Folder) },
  { key: "transfer", label: "传输", icon: markRaw(ArrowDownUp) },
  { key: "settings", label: "设置", icon: markRaw(Settings) },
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
      <component :is="it.icon" :size="16" :stroke-width="1.5" />
    </button>
    <div class="spacer"></div>
    <button class="act-btn" title="快速连接">
      <Link :size="16" :stroke-width="1.5" />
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
