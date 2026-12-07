<script setup lang="ts">
import { computed } from "vue";
import { store, fmtSpeed } from "../store";

const label = computed(() => {
  switch (store.conn.status) {
    case "online":
      return "已连接";
    case "connecting":
      return "连接中";
    case "error":
      return "连接失败";
    default:
      return "未连接";
  }
});

const dotClass = computed(() => {
  switch (store.conn.status) {
    case "online":
      return "dot-online";
    case "connecting":
      return "dot-connecting";
    default:
      return "dot-offline";
  }
});

const speed = computed(() =>
  store.transfers
    .filter((t) => t.status === "running")
    .reduce((a, t) => a + t.speed, 0)
);
</script>

<template>
  <footer class="status-bar">
    <span class="item">
      <span class="dot" :class="dotClass"></span>
      {{ label }}
    </span>
    <span class="sep"></span>
    <span class="item tabular">{{ store.conn.message || store.activeId || "—" }}</span>
    <span class="sep"></span>
    <span class="item tabular">{{ store.conn.latency }}ms</span>
    <span class="grow"></span>
    <span class="item">{{ store.conn.encoding }}</span>
    <span class="sep"></span>
    <span class="item">{{ store.conn.term }}</span>
    <span class="sep"></span>
    <span class="item tabular">{{ fmtSpeed(speed) }}</span>
  </footer>
</template>

<style scoped>
.status-bar {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  height: var(--h-statusbar);
  padding: 0 var(--pad-panel-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--glass-bg);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
}
.sep {
  width: 1px;
  height: 10px;
  background: var(--c-border-strong);
}
.grow {
  flex: 1 1 auto;
}
</style>
