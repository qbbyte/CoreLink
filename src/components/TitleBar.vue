<script setup lang="ts">
import { nextTick, ref, watch } from "vue";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Plus, X, Minus, Square } from "lucide-vue-next";
import { store, closeTab, selectTab } from "../store";

// 在纯浏览器环境（如 vite 预览）下 window API 不存在，避免模块顶层崩溃
const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
const win = inTauri ? getCurrentWindow() : null;

function newSession() {
  store.ui.editing = null;
  store.ui.newSessionOpen = true;
}

async function minimize() {
  await win?.minimize();
}
async function toggleMax() {
  await win?.toggleMaximize();
}
async function closeWin() {
  await win?.close();
}

const tabsRef = ref<HTMLElement | null>(null);

/**
 * 标签多了以后横向溢出，原来 overflow: hidden 会直接把后面的标签吃掉，
 * 没有滚动也没有下拉，用户根本不知道还开着几个。这里改成可横向滚动。
 */
function onTabsWheel(e: WheelEvent) {
  const el = tabsRef.value;
  if (!el || el.scrollWidth <= el.clientWidth || !e.deltaY) return;
  el.scrollLeft += e.deltaY;
  e.preventDefault();
}

/** 切换标签时把它滚进视野，否则新开的标签落在裁切线外面看不见 */
watch(
  () => store.activeTab,
  async () => {
    await nextTick();
    tabsRef.value
      ?.querySelector(".tab-active")
      ?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
  }
);
</script>

<template>
  <header class="title-bar glass-bar">
    <div class="brand" data-tauri-drag-region>
      <span class="logo" aria-hidden="true"></span>
      <span class="brand-name" data-tauri-drag-region>coreLink</span>
    </div>

    <nav ref="tabsRef" class="tabs" @wheel="onTabsWheel">
      <div
        v-for="t in store.tabs"
        :key="t.id"
        class="tab"
        :class="{ 'tab-active': t.id === store.activeTab }"
        @click="selectTab(t.id)"
      >
        <span class="dot" :class="t.status === 'online' ? 'dot-online' : 'dot-offline'"></span>
        <span class="tab-name ellipsis">{{ t.name }}</span>
        <button class="tab-close" title="关闭" @click.stop="closeTab(t.id)">
          <X :size="11" :stroke-width="1.5" />
        </button>
      </div>
    </nav>

    <!-- 放在滚动区外面：标签滚走时「+」不能跟着滚出去 -->
    <button class="tab-add" title="新建会话（Ctrl+T）" @click="newSession">
      <Plus :size="13" :stroke-width="1.5" />
    </button>

    <div class="spacer" data-tauri-drag-region></div>

    <div class="win-controls">
      <button class="win-btn" title="最小化" @click="minimize">
        <Minus :size="12" :stroke-width="1.5" />
      </button>
      <button class="win-btn" title="最大化" @click="toggleMax">
        <Square :size="10" :stroke-width="1.5" />
      </button>
      <button class="win-btn win-close" title="关闭" @click="closeWin">
        <X :size="12" :stroke-width="1.5" />
      </button>
    </div>
  </header>
</template>

<style scoped>
.title-bar {
  display: flex;
  align-items: center;
  height: var(--h-titlebar);
  padding-left: 16px;
  /* 用 inset 描边代替 border-bottom：激活标签的白底能盖住它，与内容区连成一体 */
  box-shadow: inset 0 -1px 0 var(--glass-border);
  overflow: hidden;
}

.brand {
  display: flex;
  align-items: center;
  gap: 7px;
  padding-right: 14px;
  flex: 0 0 auto;
}
.logo {
  width: 14px;
  height: 14px;
  border-radius: 4px;
  background: linear-gradient(155deg, #5b8bff 0%, var(--c-accent) 55%, #1f57d8 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5), 0 1px 2px rgba(47, 107, 255, 0.3);
}
.brand-name {
  font-size: var(--fs-12);
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--c-text-primary);
}

/* 贴底标签：顶部圆角贴着标题栏下沿，激活时与内容面板同色 */
.tabs {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 100%;
  min-width: 0;
  flex: 0 1 auto;
  /* 标签溢出时横向滚动（滚轮也能滚），不再直接裁掉 */
  overflow-x: auto;
  overflow-y: hidden;
  scrollbar-width: none;
}
.tabs::-webkit-scrollbar {
  display: none;
}

.tab {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 6px 0 10px;
  min-width: 104px;
  max-width: 190px;
  border-radius: 6px 6px 0 0;
  color: var(--c-text-secondary);
  transition: background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease);
}
.tab:hover {
  background: rgba(28, 42, 66, 0.045);
  color: var(--c-text-primary);
}
.tab-active {
  background: var(--c-bg-surface);
  color: var(--c-text-primary);
  /* 只画上、左、右三边，底部留空才能和下方内容区无缝相接 */
  box-shadow: inset 0 1px 0 var(--glass-border), inset 1px 0 0 var(--glass-border),
    inset -1px 0 0 var(--glass-border);
}
.tab-active::before {
  content: "";
  position: absolute;
  top: 0;
  left: 10px;
  width: 14px;
  height: 2px;
  border-radius: 0 0 2px 2px;
  background: var(--c-accent);
}
.tab-name {
  font-size: var(--fs-12);
  flex: 1 1 auto;
}
.tab-close {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
  opacity: 0;
  transition: opacity var(--dur-fast), background var(--dur-fast);
}
.tab:hover .tab-close,
.tab-active .tab-close {
  opacity: 1;
}
.tab-close:hover {
  background: var(--c-bg-sunken);
  color: var(--c-text-primary);
}

.tab-add {
  display: flex;
  align-items: center;
  justify-content: center;
  align-self: flex-end;
  flex: 0 0 auto;
  width: 28px;
  height: 28px;
  margin-left: 4px;
  border-radius: var(--r-sm) var(--r-sm) 0 0;
  color: var(--c-text-tertiary);
  transition: background var(--dur-fast), color var(--dur-fast);
}
.tab-add:hover {
  background: rgba(28, 42, 66, 0.06);
  color: var(--c-text-primary);
}

.spacer {
  flex: 1 1 auto;
  height: 100%;
}

.win-controls {
  display: flex;
  align-items: stretch;
  height: 100%;
  flex: 0 0 auto;
}
.win-btn {
  width: 46px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--c-text-tertiary);
  transition: background var(--dur-fast), color var(--dur-fast);
}
.win-btn:hover {
  background: rgba(28, 36, 48, 0.06);
  color: var(--c-text-primary);
}
.win-close:hover {
  background: var(--c-danger);
  color: #fff;
}
</style>
