<script setup lang="ts">
import { ref, markRaw } from "vue";
import { Server, ArrowDownUp, Gauge, Settings } from "lucide-vue-next";
import { store } from "../store";

const active = ref("sessions");

const items = [
  { key: "sessions", label: "会话", icon: markRaw(Server) },
  { key: "transfer", label: "传输队列", icon: markRaw(ArrowDownUp) },
  { key: "sys", label: "资源监控", icon: markRaw(Gauge) },
  { key: "settings", label: "设置与信息", icon: markRaw(Settings) },
];

function act(key: string) {
  active.value = key;
  if (key === "sessions") {
    store.ui.searchFocusTick++;
  } else if (key === "transfer" || key === "sys") {
    // 已经停在同一页时再点一次就收起；换页则切过去并展开
    if (store.ui.drawerOpen && store.ui.drawerTab === key) {
      store.ui.drawerOpen = false;
    } else {
      store.ui.drawerTab = key;
      store.ui.drawerOpen = true;
    }
  } else if (key === "settings") {
    store.ui.settingsOpen = true;
  }
}
</script>

<template>
  <aside class="activity-bar glass-pane-left">
    <button
      v-for="it in items"
      :key="it.key"
      class="act-btn"
      :class="{
        'act-active': active === it.key,
        'act-dim':
          (it.key === 'transfer' || it.key === 'sys') && !store.ui.drawerOpen,
      }"
      :title="it.label"
      @click="act(it.key)"
    >
      <component :is="it.icon" :size="16" :stroke-width="1.5" />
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
  border-right: 1px solid var(--c-border-subtle);
}
.act-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 34px;
  height: 34px;
  border-radius: var(--r-sm);
  color: var(--c-text-tertiary);
}
.act-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.act-active {
  color: var(--c-accent);
  background: var(--c-accent-soft);
}
.act-dim {
  color: var(--c-text-disabled);
}
</style>
