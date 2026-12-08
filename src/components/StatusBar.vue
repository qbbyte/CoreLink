<script setup lang="ts">
import { computed } from "vue";
import { store, fmtSpeed, openSysPanel } from "../store";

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

const speed = computed(() => {
  const total = store.transfers
    .filter((t) => t.status === "running")
    .reduce((a, t) => a + t.speed, 0);
  return total > 0 ? fmtSpeed(total) : "—";
});

/** SFTP 真实状态取代原来永远为空的延迟占位 */
const sftpLabel = computed(() => {
  if (store.conn.status !== "online") return "SFTP —";
  switch (store.sftp.status) {
    case "ready":
      return "SFTP 就绪";
    case "loading":
      return "SFTP 连接中";
    case "error":
      return "SFTP 不可用";
    default:
      return "SFTP —";
  }
});

/** 当前标签的会话，标签 id 就是会话 id */
const activeSession = computed(
  () => store.sessions.find((s) => s.id === store.activeTab) ?? null
);

/**
 * 状态栏最该回答"我连的是哪台机器"。端口只有非 22 时才写出来，
 * 免得每台都拖一条 :22 占位。
 */
const hostLabel = computed(() => {
  const s = activeSession.value;
  if (!s) return "";
  return `${s.user}@${s.host}${s.port && s.port !== 22 ? `:${s.port}` : ""}`;
});

/**
 * 状态栏只做"缩略"：看过一次资源面板后留下最后一次读数，
 * 不为了这两个数字额外开采样。点它直接跳到资源页。
 */
const sysHint = computed(() => {
  const s = store.sys.stats;
  if (!s || !s.supported) return "";
  const mem = s.memTotal ? Math.round((s.memUsed / s.memTotal) * 100) : 0;
  return `CPU ${Math.round(s.cpuPct)}% · MEM ${mem}%`;
});
</script>

<template>
  <footer class="status-bar">
    <span class="item">
      <span class="dot" :class="dotClass"></span>
      {{ label }}
    </span>
    <template v-if="hostLabel">
      <span class="sep"></span>
      <span class="item host" :title="store.conn.banner || hostLabel">
        <span class="host-name tabular">{{ hostLabel }}</span>
      </span>
    </template>
    <span class="sep"></span>
    <span class="item">{{ sftpLabel }}</span>
    <span class="grow"></span>
    <span class="item">{{ store.conn.status === "online" ? store.conn.encoding : "—" }}</span>
    <span class="sep"></span>
    <span class="item">{{ store.conn.status === "online" ? store.conn.term : "—" }}</span>
    <span class="sep"></span>
    <span class="item tabular">{{ speed }}</span>
    <span v-if="sysHint" class="sys-wrap">
      <span class="sep"></span>
      <button class="item sys-hint tabular" title="打开资源监控" @click="openSysPanel()">
        {{ sysHint }}
      </button>
    </span>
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

/* 主机串可以很长（域名 / IPv6），给个上限，超出省略，完整值和 banner 走 tooltip */
.host {
  max-width: 320px;
  min-width: 0;
  overflow: hidden;
}
.host-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.grow {
  flex: 1 1 auto;
}

.sys-wrap {
  display: inline-flex;
  align-items: center;
  gap: var(--s-2);
}

.sys-hint {
  padding: 0 4px;
  height: 16px;
  border-radius: var(--r-xs);
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.sys-hint:hover {
  background: var(--c-bg-hover);
  color: var(--c-accent);
}

/* 窄窗优先级：先牺牲这条缩略指标，它随时能点抽屉里的资源页看 */
@media (max-width: 1080px) {
  .sys-wrap {
    display: none;
  }
  .host {
    max-width: 180px;
  }
}
</style>
