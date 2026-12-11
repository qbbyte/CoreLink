<script setup lang="ts">
/**
 * 各核心负载：每个逻辑核心一条横条，宽度按占用率填。
 *
 * 核多的时候（32/64 核的机器很常见）不全列，取最前面 16 条并提示剩余数量，
 * 否则一张卡片能占掉半屏。顺序保持 cpu0、cpu1…，比按占用排序更容易对照。
 */

import { computed } from "vue";

const props = defineProps<{ pct: number[] }>();

const MAX = 16;

const rows = computed(() =>
  props.pct.slice(0, MAX).map((v, i) => ({ i, v: Math.min(100, Math.max(0, v)) }))
);
const rest = computed(() => Math.max(0, props.pct.length - MAX));

/** 阈值固定，不跟主题走：这三档是"看得懂"的语义色 */
function level(v: number) {
  if (v >= 85) return "danger";
  if (v >= 60) return "warn";
  return "ok";
}
</script>

<template>
  <div class="cores">
    <div v-for="r in rows" :key="r.i" class="core" :title="`cpu${r.i} ${r.v.toFixed(1)}%`">
      <span class="idx tabular">cpu{{ r.i }}</span>
      <span class="track">
        <i :class="level(r.v)" :style="{ width: `${r.v}%` }"></i>
      </span>
      <span class="val tabular">{{ Math.round(r.v) }}%</span>
    </div>
    <p v-if="rest" class="rest">另有 {{ rest }} 个核心未显示</p>
  </div>
</template>

<style scoped>
.cores {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(132px, 1fr));
  gap: 4px var(--s-3);
}

.core {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) 30px;
  align-items: center;
  gap: 6px;
  height: 18px;
}

.idx {
  font-size: 10px;
  color: var(--c-text-tertiary);
}

.track {
  height: 5px;
  border-radius: 3px;
  background: var(--c-inlay);
  overflow: hidden;
}

.track i {
  display: block;
  height: 100%;
  border-radius: 3px;
  transition: width 0.4s var(--ease);
}
.track i.ok {
  background: var(--c-accent);
}
.track i.warn {
  background: var(--c-warning);
}
.track i.danger {
  background: var(--c-danger);
}

.val {
  font-size: 10px;
  color: var(--c-text-secondary);
  text-align: right;
}

.rest {
  grid-column: 1 / -1;
  margin: 2px 0 0;
  font-size: 10px;
  color: var(--c-text-tertiary);
}
</style>
