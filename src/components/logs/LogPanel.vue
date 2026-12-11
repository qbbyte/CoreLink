<script setup lang="ts">
/**
 * 工具面板的「日志」页：把本机事件按时间倒序排出来。
 *
 * 没有搜索框，只给一个「仅看异常」开关 —— 正常情况下一天也就几十行，
 * 真正要翻的时候是在查"刚才那次传输为什么失败"，按级别筛比输关键词快。
 */

import { computed, ref } from "vue";
import { ScrollText, Trash2 } from "lucide-vue-next";

import { clearLogs, logState, type LogLevel } from "../../stores/eventlog";

const onlyProblem = ref(false);

const rows = computed(() => {
  const list = logState.events;
  return onlyProblem.value ? list.filter((e) => e.level !== "info") : list;
});

/** 新事件在数组尾部，展示时倒过来，最新的一条在最上面 */
const shown = computed(() => [...rows.value].reverse());

const levelText: Record<LogLevel, string> = {
  info: "正常",
  warn: "注意",
  error: "错误",
};

function time(at: number) {
  const d = new Date(at);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
</script>

<template>
  <section class="logp">
    <div class="logp-bar">
      <span class="logp-count tabular">{{ logState.events.length }} 条</span>
      <label class="logp-filter">
        <input v-model="onlyProblem" type="checkbox" />
        仅看异常
      </label>
      <span class="grow"></span>
      <button
        class="logp-clear"
        title="清空日志"
        :disabled="!logState.events.length"
        @click="clearLogs"
      >
        <Trash2 :size="12" :stroke-width="1.5" />
      </button>
    </div>

    <div v-if="!logState.events.length" class="logp-empty">
      <ScrollText :size="20" :stroke-width="1.5" />
      <p>还没有事件。连一台主机，这里的连接、传输、转发都会记下来。</p>
    </div>
    <ul v-else-if="!shown.length" class="logp-empty">
      <p>没有异常事件。</p>
    </ul>
    <ul v-else class="logp-list">
      <li v-for="e in shown" :key="e.id" class="logp-row" :class="e.level">
        <span class="logp-time mono tabular">{{ time(e.at) }}</span>
        <span class="logp-dot" :title="levelText[e.level]"></span>
        <span class="logp-scope">{{ e.scope }}</span>
        <span class="logp-text ellipsis" :title="e.text">{{ e.text }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.logp {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.logp-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
  height: 30px;
  padding: 0 10px;
  border-bottom: 1px solid var(--c-border-subtle);
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

.logp-filter {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.logp-filter input {
  width: 12px;
  height: 12px;
  accent-color: var(--c-accent);
}

.logp-clear {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.logp-clear:hover:not(:disabled) {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.logp-clear:disabled {
  opacity: 0.4;
}

.logp-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px 20px;
  color: var(--c-text-tertiary);
  font-size: var(--fs-12);
  text-align: center;
  line-height: 1.6;
}

.logp-list {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 4px 0;
}

.logp-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: var(--h-row-file);
  padding: 0 10px;
  font-size: var(--fs-12);
}
.logp-row:hover {
  background: var(--c-bg-hover);
}

.logp-time {
  flex: 0 0 auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

/* 级别只用一个小圆点，不给整行上底色，一屏几十行也不吵 */
.logp-dot {
  flex: 0 0 auto;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--c-accent);
}
.logp-row.warn .logp-dot {
  background: var(--c-warn, #d29a35);
}
.logp-row.error .logp-dot {
  background: var(--c-danger, #d14b4b);
}

.logp-scope {
  flex: 0 0 auto;
  padding: 0 5px;
  height: 16px;
  line-height: 16px;
  border-radius: var(--r-xs);
  background: var(--c-bg-subtle, rgba(28, 42, 66, 0.05));
  font-size: 10px;
  color: var(--c-text-secondary);
}

.logp-text {
  flex: 1;
  min-width: 0;
  color: var(--c-text-primary);
}
.logp-row.error .logp-text {
  color: var(--c-danger, #d14b4b);
}
</style>
