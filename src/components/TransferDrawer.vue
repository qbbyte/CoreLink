<script setup lang="ts">
import { ref, computed } from "vue";
import { store, fmtSize, fmtSpeed } from "../store";

const filter = ref<"all" | "running" | "done">("all");

const list = computed(() => {
  if (filter.value === "all") return store.transfers;
  if (filter.value === "running") return store.transfers.filter((t) => t.status === "running");
  return store.transfers.filter((t) => t.status === "done");
});

function pct(t: { size: number; transferred: number }) {
  if (!t.size) return 0;
  return Math.min(100, Math.round((t.transferred / t.size) * 100));
}
</script>

<template>
  <section class="panel drawer">
    <div class="panel-toolbar">
      <span class="panel-title">传输队列</span>
      <span class="badge tabular">{{ store.transfers.filter((t) => t.status === "running").length }}</span>
      <div class="segs">
        <button class="seg" :class="{ 'seg-on': filter === 'all' }" @click="filter = 'all'">全部</button>
        <button class="seg" :class="{ 'seg-on': filter === 'running' }" @click="filter = 'running'">进行中</button>
        <button class="seg" :class="{ 'seg-on': filter === 'done' }" @click="filter = 'done'">已完成</button>
      </div>
      <span class="grow"></span>
      <button class="link">全部暂停</button>
      <button class="link">清空已完成</button>
    </div>

    <div class="scroll-y rows">
      <div v-for="t in list" :key="t.id" class="task">
        <span class="dir" :class="t.dir === 'up' ? 'dir-up' : 'dir-down'">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.2">
            <path :d="t.dir === 'up' ? 'M6 9V3m0 0L3.5 5.5M6 3l2.5 2.5' : 'M6 3v6m0 0L3.5 6.5M6 9l2.5-2.5'" />
          </svg>
        </span>
        <span class="tname ellipsis">{{ t.name }}</span>
        <span class="tpath ellipsis tabular">{{ t.target }}</span>
        <span class="tstate">
          <template v-if="t.status === 'done'">
            <span class="tag tag-success">完成</span>
          </template>
          <template v-else-if="t.status === 'failed'">
            <span class="tag tag-danger">失败</span>
          </template>
          <template v-else>
            <span class="tsize tabular">{{ fmtSize(t.transferred) }} / {{ fmtSize(t.size) }}</span>
          </template>
        </span>
        <span class="tspeed tabular">{{ t.status === "running" ? fmtSpeed(t.speed) : "—" }}</span>
        <span class="tact">
          <button class="mini" :title="t.status === 'running' ? '暂停' : '开始'">
            <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
              <template v-if="t.status === 'running'"><rect x="2" y="2" width="2" height="6" /><rect x="6" y="2" width="2" height="6" /></template>
              <template v-else><path d="M3 2l5 3-5 3z" /></template>
            </svg>
          </button>
          <button class="mini" title="取消">
            <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" stroke-width="1.1" /></svg>
          </button>
        </span>
        <span class="bar">
          <span class="bar-in" :class="{ 'bar-done': t.status === 'done' }" :style="{ width: pct(t) + '%' }"></span>
        </span>
      </div>
    </div>
  </section>
</template>

<style scoped>
.drawer {
  border-top: 1px solid var(--c-border-subtle);
  border-left: 1px solid var(--c-border-subtle);
}
.badge {
  height: 16px;
  min-width: 16px;
  padding: 0 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: var(--c-accent-soft);
  color: var(--c-accent);
  font-size: 10px;
}
.segs {
  display: flex;
  gap: 2px;
  margin-left: var(--s-2);
}
.seg {
  height: 22px;
  padding: 0 var(--s-2);
  border-radius: var(--r-xs);
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.seg:hover {
  background: var(--c-bg-hover);
}
.seg-on {
  background: var(--c-bg-active);
  color: var(--c-accent);
}
.link {
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
  padding: 0 6px;
  height: 22px;
  border-radius: var(--r-xs);
}
.link:hover {
  background: var(--c-bg-hover);
  color: var(--c-accent);
}

.rows {
  flex: 1 1 auto;
}

.task {
  position: relative;
  display: grid;
  grid-template-columns: 16px minmax(120px, 1.1fr) minmax(100px, 1fr) auto 88px 44px;
  align-items: center;
  gap: var(--s-2);
  height: 44px;
  padding: 0 var(--pad-row-x) 2px;
  border-bottom: 1px solid var(--c-border-subtle);
}
.task:hover {
  background: var(--c-bg-hover);
}
.dir {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: var(--r-xs);
}
.dir-down {
  color: var(--c-accent);
  background: var(--c-accent-soft);
}
.dir-up {
  color: var(--c-success);
  background: var(--c-success-soft);
}
.tname {
  font-size: var(--fs-13);
}
.tpath {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.tsize {
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.tspeed {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  text-align: right;
}
.tact {
  display: flex;
  gap: 2px;
  justify-content: flex-end;
}
.mini {
  width: 18px;
  height: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.mini:hover {
  background: var(--c-bg-sunken);
  color: var(--c-text-primary);
}
.bar {
  position: absolute;
  left: var(--pad-row-x);
  right: var(--pad-row-x);
  bottom: 0;
  height: 2px;
  background: var(--c-bg-sunken);
  border-radius: 1px;
  overflow: hidden;
}
.bar-in {
  display: block;
  height: 100%;
  background: var(--c-accent);
  transition: width var(--dur-base) var(--ease);
}
.bar-done {
  background: var(--c-success);
}
</style>
