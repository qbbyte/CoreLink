<script setup lang="ts">
/**
 * 四张资源卡片：负载 / CPU / 内存 / 磁盘。
 *
 * 纯展示：只吃 `SysStats`，不自己发请求。窄窗下由 CSS 把环整体调小，
 * 卡片本身仍是四列，避免换成两行把抽屉撑爆。
 */

import { computed } from "vue";

import type { SysStats } from "../../types";
import SysRing from "./SysRing.vue";

const props = defineProps<{ stats: SysStats }>();

function ratio(used: number, total: number) {
  return total ? Math.min(100, Math.max(0, (used / total) * 100)) : 0;
}

/** 卡片上的紧凑体积：`5.2GB` / `512MB`，比 fmtSize 更适合当大字 */
function compact(n: number) {
  const g = n / 1024 ** 3;
  if (g >= 1) return `${g.toFixed(1)}GB`;
  return `${Math.round(n / 1024 ** 2)}MB`;
}

const cores = computed(() => props.stats.cores || 1);
const load = computed(() => props.stats.load[0] ?? 0);
/** 用 1 分钟负载除以核数，近似"排队程度"，和百分比同一个语义 */
const loadPct = computed(() => Math.min(100, (load.value / cores.value) * 100));
const loadText = computed(() => {
  if (loadPct.value >= 92) return "负载很高";
  if (loadPct.value >= 80) return "负载偏高";
  return "运行流畅";
});

const memPct = computed(() => ratio(props.stats.memUsed, props.stats.memTotal));
const memText = computed(
  () => `${compact(props.stats.memUsed)} / ${compact(props.stats.memTotal)}`
);
const swapText = computed(() =>
  props.stats.swapTotal > 0
    ? `交换 ${compact(props.stats.swapUsed)} / ${compact(props.stats.swapTotal)}`
    : "无交换分区"
);

const disk = computed(() => props.stats.disks[0] ?? null);
const diskPct = computed(() => (disk.value ? ratio(disk.value.used, disk.value.total) : 0));
const diskText = computed(() =>
  disk.value ? `${compact(disk.value.used)} / ${compact(disk.value.total)}` : "—"
);
const diskLabel = computed(() => (disk.value ? `磁盘 ${disk.value.mount}` : "磁盘"));
/** 卡片放不下设备名与可用量，塞进 tooltip */
const diskTip = computed(() =>
  disk.value
    ? `${disk.value.fs} → ${disk.value.mount}\n已用 ${compact(disk.value.used)} / ${compact(
        disk.value.total
      )}\n可用 ${compact(disk.value.avail)}`
    : "磁盘"
);
</script>

<template>
  <div class="cards">
    <article class="card" :title="`1 分钟平均负载 ${load.toFixed(2)}，${cores} 核`">
      <div class="info">
        <span class="label">负载</span>
        <strong class="big">{{ loadText }}</strong>
        <span class="sub tabular">{{ load.toFixed(2) }} · {{ cores }} 核</span>
      </div>
      <SysRing :pct="loadPct" :size="88" :width="9" />
    </article>

    <article class="card" :title="`CPU 占用 ${stats.cpuPct.toFixed(1)}%`">
      <div class="info">
        <span class="label">CPU</span>
        <strong class="big">{{ cores }} 核心</strong>
        <span class="sub tabular">{{ stats.cpuPct.toFixed(1) }}% 使用中</span>
      </div>
      <SysRing :pct="stats.cpuPct" :size="88" :width="9" />
    </article>

    <article
      class="card"
      :title="`内存 ${memText}，可用 ${compact(props.stats.memAvail)}，缓存 ${compact(
        props.stats.memCached
      )}，${swapText}`"
    >
      <div class="info">
        <span class="label">内存</span>
        <strong class="big tabular">{{ memText }}</strong>
        <span class="sub ellipsis">{{ swapText }}</span>
      </div>
      <SysRing :pct="memPct" :size="88" :width="9" />
    </article>

    <article class="card" :title="diskTip">
      <div class="info">
        <span class="label ellipsis">{{ diskLabel }}</span>
        <strong class="big tabular">{{ diskText }}</strong>
        <span class="sub tabular">{{ Math.round(diskPct) }}% 已用</span>
      </div>
      <SysRing :pct="diskPct" :size="88" :width="9" />
    </article>
  </div>
</template>

<style scoped>
.cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--s-2);
  /* 面板是纵向 flex，卡片区不能被压扁，否则窄宽换行后会压到下一个区块上 */
  flex: 0 0 auto;
  min-height: 0;
}

.card {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  min-width: 0;
  padding: var(--s-2) var(--s-3);
  border: 1px solid var(--c-border-subtle);
  border-radius: var(--r-md);
  background: var(--c-bg-surface);
}

.info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  flex: 1 1 auto;
}

.label {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.big {
  font-size: var(--fs-15);
  font-weight: 600;
  color: var(--c-text-primary);
  line-height: 1.25;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sub {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 窄窗只缩小环，不换行：抽屉高度就那么点，两行会被裁掉 */
@media (max-width: 1240px) {
  .cards {
    --ring-size: 68px;
  }
}
@media (max-width: 980px) {
  .cards {
    --ring-size: 56px;
  }
  .big {
    font-size: var(--fs-12);
    letter-spacing: -0.01em;
  }
}

/* 中宽（面板 460–1000px 都会落进来）：四列会把「2.1GB / 3.7GB」挤成省略号，
   改成 2×2，环缩到 60px 把宽度让给文字 */
@container (max-width: 1000px) {
  .cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .card {
    padding: 6px 10px;
  }
  .card :deep(svg) {
    width: 60px;
    height: 60px;
    flex: 0 0 auto;
  }
  .big {
    font-size: var(--fs-13);
  }
}

/* 再窄就单列：两列也会把「8.6GB / 40.0GB」砍成省略号 */
@container (max-width: 460px) {
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }
  .card {
    padding: 6px var(--s-2);
    gap: 6px;
  }
  .card :deep(svg) {
    width: 44px;
    height: 44px;
    flex: 0 0 auto;
  }
  .big {
    font-size: var(--fs-13);
  }
}
</style>
