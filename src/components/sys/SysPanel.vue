<script setup lang="ts">
/**
 * 资源监控页（抽屉里的第二个 tab）。
 *
 * 挂载即开始采样、卸载即停 —— 抽屉收起或切到传输队列时组件被 `v-if` 摘掉，
 * 远端那边就不会再有 /proc 读取。
 */

import { computed, onMounted, onUnmounted, watch } from "vue";

import { fmtSpeed, startSampling, stopSampling, store } from "../../store";
import SysCards from "./SysCards.vue";

const stats = computed(() => store.sys.stats);
const error = computed(() => store.sys.error);
const connected = computed(() => Boolean(store.conn.sessionId));

const uptime = computed(() => {
  const s = stats.value?.uptimeSecs ?? 0;
  const d = Math.floor(s / 86_400);
  const h = Math.floor((s % 86_400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  return `${m} 分`;
});

/** 只取前三，一行放得下；完整列表留给 title */
const topText = computed(() => {
  const list = stats.value?.procs ?? [];
  return list
    .slice(0, 3)
    .map((p) => `${p.name} ${p.cpu.toFixed(1)}%`)
    .join(" · ");
});

onMounted(() => startSampling());
onUnmounted(() => stopSampling());

// 切标签后是另一台机器，立刻重采一次，不等下一个 2 秒
watch(
  () => store.conn.sessionId,
  () => startSampling()
);
</script>

<template>
  <div class="sys">
    <div v-if="!connected" class="hint">连接一台主机后即可查看资源占用</div>
    <div v-else-if="!stats" class="hint">正在采样…</div>
    <div v-else-if="!stats.supported" class="hint">{{ stats.reason }}</div>

    <template v-else>
      <SysCards :stats="stats" />

      <div class="foot">
        <span class="mono ellipsis tops" :title="topText || '无进程数据'">
          {{ topText || "无进程数据" }}
        </span>
        <span class="grow"></span>
        <span class="tabular">↓ {{ fmtSpeed(stats.netRx) }}</span>
        <span class="tabular">↑ {{ fmtSpeed(stats.netTx) }}</span>
        <span class="sep"></span>
        <span>运行 {{ uptime }}</span>
        <span v-if="error" class="bad" :title="error">采样失败</span>
      </div>
    </template>
  </div>
</template>

<style scoped>
.sys {
  display: flex;
  flex-direction: column;
  gap: var(--s-2);
  min-height: 0;
  padding: var(--s-2) var(--pad-panel-x) var(--s-1);
  background: var(--c-bg-subtle);
}

.foot {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  height: 18px;
  flex: 0 0 auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  white-space: nowrap;
}

/* 进程名可能很长，让它先被压缩，右边的网速与运行时长保持完整 */
.tops {
  min-width: 0;
  max-width: 46%;
}

.sep {
  width: 1px;
  height: 10px;
  background: var(--c-border-strong);
}

.bad {
  color: var(--c-danger);
}

.hint {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1 1 auto;
  font-size: var(--fs-12);
  color: var(--c-text-tertiary);
}
</style>
