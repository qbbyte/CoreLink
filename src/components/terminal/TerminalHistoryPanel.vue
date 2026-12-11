<script setup lang="ts">
/**
 * 命令历史条：挂在终端底部，Ctrl+Shift+H 唤出。
 *
 * 为什么在这儿而不是做成独立窗口：看历史的场景永远是"我正在这个终端里，
 * 想找刚才那条命令"，所以它必须贴着提示符出现，选完立刻能改参数再回车。
 * Enter 只插入不执行（Ctrl+Enter 才执行）—— 历史里全是危险命令，插进去还能改。
 */
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { Clock, CornerDownLeft, Eraser, Play, Search, X } from "lucide-vue-next";
import { clearHistory, explain, removeHistory, store } from "../../store";

const emit = defineEmits<{
  /** 插到提示符后面，不执行 */
  pick: [cmd: string];
  /** 插进去并直接回车 */
  run: [cmd: string];
  close: [];
}>();

const kw = ref("");
const sel = ref(0);
const input = ref<HTMLInputElement>();

const rows = computed(() => {
  const q = kw.value.trim().toLowerCase();
  const all = store.ui.cmdHistory;
  if (!q) return all;
  return all.filter((c) => c.toLowerCase().includes(q));
});

/** 选中项滚进可视区 */
watch(sel, async () => {
  await nextTick();
  document.querySelector(".hist-item.is-on")?.scrollIntoView({ block: "nearest" });
});

watch(rows, () => {
  if (sel.value >= rows.value.length) sel.value = 0;
});

onMounted(() => input.value?.focus());

function onKey(e: KeyboardEvent) {
  if (e.key === "Escape") {
    e.preventDefault();
    emit("close");
    return;
  }
  if (e.key === "ArrowDown") {
    e.preventDefault();
    sel.value = rows.value.length ? (sel.value + 1) % rows.value.length : 0;
    return;
  }
  if (e.key === "ArrowUp") {
    e.preventDefault();
    sel.value = rows.value.length ? (sel.value - 1 + rows.value.length) % rows.value.length : 0;
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    const cmd = rows.value[sel.value];
    if (!cmd) return;
    if (e.ctrlKey || e.metaKey) emit("run", cmd);
    else emit("pick", cmd);
  }
}

function pick(cmd: string) {
  emit("pick", cmd);
}
</script>

<template>
  <!-- 浮层而不是内嵌条：内嵌会挤压终端高度、触发 refit，正在看的输出被顶走 -->
  <div class="hist-mask" @mousedown.self="emit('close')" @contextmenu.prevent>
    <div class="hist-panel" @keydown="onKey">
      <div class="hist-head">
        <Search :size="12" :stroke-width="1.5" class="hist-ico" />
        <input
          ref="input"
          v-model="kw"
          class="hist-input"
          placeholder="搜索历史命令"
          spellcheck="false"
          @input="sel = 0"
        />
        <span class="hist-n">{{ rows.length }} 条</span>
        <button
          v-if="store.ui.cmdHistory.length"
          class="hist-btn"
          title="清空历史"
          @click="clearHistory()"
        >
          <Eraser :size="12" :stroke-width="1.5" />
        </button>
        <button class="hist-btn" title="关闭（Esc）" @click="emit('close')">
          <X :size="12" :stroke-width="1.5" />
        </button>
      </div>

      <ul v-if="rows.length" class="hist-list">
        <li
          v-for="(cmd, i) in rows"
          :key="cmd"
          class="hist-item"
          :class="{ 'is-on': i === sel }"
          :title="explain(cmd) ? `${cmd} —— ${explain(cmd)}` : cmd"
          @mouseenter="sel = i"
          @click="pick(cmd)"
        >
          <code class="hist-cmd">{{ cmd }}</code>
          <span v-if="explain(cmd)" class="hist-note">{{ explain(cmd) }}</span>
          <button class="hist-del" title="从历史里删掉这条" @click.stop="removeHistory(cmd)">
            <X :size="11" :stroke-width="1.5" />
          </button>
        </li>
      </ul>
      <div v-else class="hist-empty">
        <Clock :size="13" :stroke-width="1.5" />
        {{ kw ? "没有匹配的历史命令" : "还没有记录到命令，敲过回车就会出现" }}
      </div>

      <div class="hist-foot">
        <span><CornerDownLeft :size="11" :stroke-width="1.5" />插入</span>
        <span><Play :size="11" :stroke-width="1.5" />Ctrl+Enter 直接执行</span>
        <span>↑↓ 选择 · Esc 关闭</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 遮罩挂在整个终端面板上，终端尺寸不变 → 不会 refit，正在看的内容不动 */
.hist-mask {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 52px 16px 16px;
  background: rgba(16, 24, 40, 0.18);
}
.hist-panel {
  display: flex;
  flex-direction: column;
  width: min(640px, 100%);
  max-height: 100%;
  overflow: hidden;
  border: 1px solid var(--c-border-subtle);
  border-radius: var(--r-lg, 10px);
  background: var(--c-bg-surface);
  box-shadow: 0 16px 40px rgba(16, 24, 40, 0.2);
}
.hist-head {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 38px;
  padding: 0 8px 0 12px;
  border-bottom: 1px solid var(--c-border-subtle);
  flex: 0 0 auto;
}
.hist-ico {
  flex: 0 0 auto;
  color: var(--c-text-tertiary);
}
.hist-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-xs);
  background: var(--c-bg-surface);
  font-size: var(--fs-12);
  outline: none;
}
.hist-input:focus {
  border-color: var(--c-accent);
}
.hist-n {
  flex: 0 0 auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  font-variant-numeric: tabular-nums;
}
.hist-btn {
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  border: none;
  border-radius: var(--r-xs);
  background: transparent;
  color: var(--c-text-secondary);
  cursor: pointer;
}
.hist-btn:hover {
  background: var(--c-bg-hover, rgba(0, 0, 0, 0.05));
  color: var(--c-text-primary);
}
.hist-list {
  flex: 1 1 auto;
  margin: 0;
  padding: 6px;
  overflow-y: auto;
  list-style: none;
}
.hist-item {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 30px;
  padding: 0 8px;
  border-radius: var(--r-sm, 6px);
  cursor: pointer;
}
.hist-item.is-on {
  background: var(--c-accent-soft, rgba(47, 107, 255, 0.1));
}
.hist-cmd {
  flex: 0 1 auto;
  min-width: 0;
  max-width: 62%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: var(--fs-12);
  color: var(--c-text-primary);
}
/* 命令说明：贴着命令右端，允许被挤掉，永远不抢命令本身的空间 */
.hist-note {
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.hist-del {
  flex: 0 0 auto;
  margin-left: auto;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: none;
  border-radius: var(--r-xs);
  background: transparent;
  color: var(--c-text-tertiary);
  cursor: pointer;
  opacity: 0;
}
.hist-item:hover .hist-del {
  opacity: 1;
}
.hist-del:hover {
  color: var(--c-danger);
  background: var(--c-danger-soft);
}
.hist-empty {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 20px 14px 22px;
  font-size: var(--fs-12);
  color: var(--c-text-tertiary);
}
.hist-foot {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  height: 26px;
  padding: 0 12px;
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.hist-foot span {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}
</style>
