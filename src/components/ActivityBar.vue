<script setup lang="ts">
import { ref, markRaw } from "vue";
import { Server, ArrowDownUp, Gauge, Settings, FolderTree } from "lucide-vue-next";
import { store } from "../store";

const active = ref("sessions");

const items = [
  { key: "sessions", label: "会话", icon: markRaw(Server) },
  // 只在窄窗出现：宽窗时文件面板常驻第四列，不需要入口
  { key: "files", label: "文件面板", icon: markRaw(FolderTree), narrow: true },
  { key: "transfer", label: "传输队列", icon: markRaw(ArrowDownUp) },
  { key: "sys", label: "资源监控", icon: markRaw(Gauge) },
  { key: "settings", label: "设置与信息", icon: markRaw(Settings) },
];

function isActive(key: string) {
  if (key === "files") return store.ui.sftpOpen;
  return active.value === key;
}

function act(key: string) {
  if (key === "files") {
    store.ui.sftpOpen = !store.ui.sftpOpen;
    return;
  }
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
        'narrow-only': it.narrow,
        'act-active': isActive(it.key),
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

/* 宽窗隐藏，窄窗（文件面板改成浮层）才需要这个入口 */
.narrow-only {
  display: none;
}
@media (max-width: 1100px) {
  .narrow-only {
    display: flex;
  }
}
</style>
