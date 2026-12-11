<script setup lang="ts">
/**
 * 分区表：每个挂载点一行，挂载点 + 设备名 + 进度条 + 已用比例。
 *
 * 只在 tooltip 里放"已用 / 总量 / 可用"的完整数字——一列塞三段文字在 320px
 * 的面板里必然被省略号吃掉，进度条加百分比已经足够判断"要不要清理"。
 */

import type { DiskStat } from "../../types";
import { fmtSize } from "../../store";

const props = defineProps<{ disks: DiskStat[] }>();

function pct(d: DiskStat) {
  return d.total ? Math.min(100, Math.max(0, (d.used / d.total) * 100)) : 0;
}

function level(v: number) {
  if (v >= 90) return "danger";
  if (v >= 75) return "warn";
  return "ok";
}

function tip(d: DiskStat) {
  return [
    `${d.fs} → ${d.mount}`,
    `已用 ${fmtSize(d.used)} / ${fmtSize(d.total)}`,
    `可用 ${fmtSize(d.avail)}`,
  ].join("\n");
}

/** 设备名前缀冗长（/dev/mapper/vg-root），行内保留，靠 CSS 截断 */
const rows = props.disks;
</script>

<template>
  <ul class="disks">
    <li v-for="d in rows" :key="d.mount" class="row" :title="tip(d)">
      <span class="mnt ellipsis">{{ d.mount }}</span>
      <span class="bar">
        <i :class="level(pct(d))" :style="{ width: `${pct(d)}%` }"></i>
      </span>
      <span class="pct tabular">{{ Math.round(pct(d)) }}%</span>
      <span class="dev ellipsis">{{ d.fs }}</span>
    </li>
  </ul>
</template>

<style scoped>
.disks {
  list-style: none;
  margin: 0;
  padding: 0;
}

.row {
  display: grid;
  grid-template-columns: minmax(72px, 30%) minmax(0, 1fr) 30px;
  grid-template-areas:
    "mnt bar pct"
    "dev bar pct";
  align-items: center;
  gap: 0 8px;
  padding: 4px 0;
  border-bottom: 1px solid var(--c-border-subtle);
}
.row:last-child {
  border-bottom: 0;
}

.mnt {
  grid-area: mnt;
  font-size: var(--fs-12);
  color: var(--c-text-primary);
}

.dev {
  grid-area: dev;
  font-size: 10px;
  color: var(--c-text-tertiary);
  line-height: 1.2;
}

.bar {
  grid-area: bar;
  height: 5px;
  border-radius: 3px;
  background: var(--c-inlay);
  overflow: hidden;
}

.bar i {
  display: block;
  height: 100%;
  border-radius: 3px;
  transition: width 0.4s var(--ease);
}
.bar i.ok {
  background: var(--c-accent);
}
.bar i.warn {
  background: var(--c-warning);
}
.bar i.danger {
  background: var(--c-danger);
}

.pct {
  grid-area: pct;
  text-align: right;
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
</style>
