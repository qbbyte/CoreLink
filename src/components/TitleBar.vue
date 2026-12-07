<script setup lang="ts">
import { getCurrentWindow } from "@tauri-apps/api/window";
import { store, closeTab, selectSession } from "../store";

const win = getCurrentWindow();

async function minimize() {
  await win.minimize();
}
async function toggleMax() {
  await win.toggleMaximize();
}
async function closeWin() {
  await win.close();
}
</script>

<template>
  <header class="title-bar glass-bar">
    <div class="brand">
      <span class="logo" aria-hidden="true"></span>
      <span class="brand-name">coreLink</span>
    </div>

    <nav class="tabs">
      <div
        v-for="t in store.tabs"
        :key="t.id"
        class="tab"
        :class="{ 'tab-active': t.id === store.activeTab }"
        @click="selectSession(t.id)"
      >
        <span class="dot" :class="t.status === 'online' ? 'dot-online' : 'dot-offline'"></span>
        <span class="tab-name ellipsis">{{ t.name }}</span>
        <button class="tab-close" title="关闭" @click.stop="closeTab(t.id)">
          <svg width="10" height="10" viewBox="0 0 10 10">
            <path d="M2 2l6 6M8 2l-6 6" stroke="currentColor" stroke-width="1.2" fill="none" />
          </svg>
        </button>
      </div>
      <button class="tab-add" title="新建会话（Ctrl+T）">
        <svg width="12" height="12" viewBox="0 0 12 12">
          <path d="M6 2v8M2 6h8" stroke="currentColor" stroke-width="1.2" fill="none" />
        </svg>
      </button>
    </nav>

    <div class="spacer" data-tauri-drag-region></div>

    <div class="win-controls">
      <button class="win-btn" title="最小化" @click="minimize">
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2 5h6" stroke="currentColor" stroke-width="1.1" /></svg>
      </button>
      <button class="win-btn" title="最大化" @click="toggleMax">
        <svg width="10" height="10" viewBox="0 0 10 10"><rect x="2.5" y="2.5" width="5" height="5" stroke="currentColor" stroke-width="1.1" fill="none" /></svg>
      </button>
      <button class="win-btn win-close" title="关闭" @click="closeWin">
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5" stroke="currentColor" stroke-width="1.1" /></svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.title-bar {
  display: flex;
  align-items: center;
  height: var(--h-titlebar);
  padding-left: var(--s-3);
  border-bottom: 1px solid var(--glass-border);
  overflow: hidden;
}

.brand {
  display: flex;
  align-items: center;
  gap: 6px;
  padding-right: var(--s-3);
  flex: 0 0 auto;
}
.logo {
  width: 12px;
  height: 12px;
  border-radius: 3px;
  background: var(--c-accent);
  box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.5);
}
.brand-name {
  font-size: var(--fs-12);
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--c-text-secondary);
}

.tabs {
  display: flex;
  align-items: stretch;
  height: 100%;
  overflow: hidden;
  flex: 0 1 auto;
}

.tab {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 100%;
  padding: 0 var(--s-2) 0 var(--s-3);
  min-width: 120px;
  max-width: 200px;
  border-right: 1px solid var(--c-border-subtle);
  color: var(--c-text-secondary);
  transition: background var(--dur-fast) var(--ease), color var(--dur-fast) var(--ease);
}
.tab:hover {
  background: var(--c-bg-hover);
}
.tab-active {
  background: var(--c-bg-surface);
  color: var(--c-text-primary);
}
.tab-active::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 2px;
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
  transition: opacity var(--dur-fast);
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
  width: 32px;
  color: var(--c-text-tertiary);
  border-right: 1px solid var(--c-border-subtle);
}
.tab-add:hover {
  background: var(--c-bg-hover);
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
  width: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--c-text-secondary);
  transition: background var(--dur-fast);
}
.win-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.win-close:hover {
  background: var(--c-danger);
  color: #fff;
}
</style>
