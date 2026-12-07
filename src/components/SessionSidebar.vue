<script setup lang="ts">
import { ref, computed } from "vue";
import { store, selectSession, openTab } from "../store";

const q = ref("");

const filtered = computed(() =>
  store.groups
    .map((g) => ({
      name: g.name,
      sessions: g.sessions.filter(
        (s) => !q.value || s.name.includes(q.value) || s.host.includes(q.value)
      ),
    }))
    .filter((g) => g.sessions.length > 0)
);

function pick(id: string, name: string, host: string, port: number, user: string) {
  selectSession(id);
  openTab({ id, name, host, port, user });
}
</script>

<template>
  <aside class="panel sidebar">
    <div class="panel-toolbar">
      <input v-model="q" class="search" placeholder="搜索会话 / 主机" spellcheck="false" />
      <button class="icon-btn" title="新建会话">
        <svg width="12" height="12" viewBox="0 0 12 12"><path d="M6 2v8M2 6h8" stroke="currentColor" stroke-width="1.2" fill="none" /></svg>
      </button>
    </div>

    <div class="scroll-y list">
      <div v-for="g in filtered" :key="g.name" class="group">
        <div class="group-head">
          <svg class="caret" width="8" height="8" viewBox="0 0 8 8"><path d="M2 3l2 2 2-2" stroke="currentColor" stroke-width="1.1" fill="none" /></svg>
          <span>{{ g.name }}</span>
          <span class="count">{{ g.sessions.length }}</span>
        </div>
        <div
          v-for="s in g.sessions"
          :key="s.id"
          class="row-tree"
          :class="{ 'row-tree-active': s.id === store.activeId }"
          @click="pick(s.id, s.name, s.host, s.port, s.user)"
        >
          <span class="dot" :class="s.id === store.activeId ? 'dot-online' : 'dot-offline'"></span>
          <span class="ellipsis name">{{ s.name }}</span>
          <span class="host tabular">{{ s.user }}@{{ s.host }}</span>
        </div>
      </div>

      <div class="empty-hint">
        <button class="quick-connect">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">
            <path d="M5.5 10.5l5-5M5 3.5L3.5 5a4 4 0 000 5.5M11 12.5L12.5 11a4 4 0 000-5.5" />
          </svg>
          快速连接
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  border-right: 1px solid var(--c-border-subtle);
}

.search {
  flex: 1 1 auto;
  height: 24px;
  min-width: 0;
  padding: 0 var(--s-2);
  border: 1px solid var(--c-border-subtle);
  border-radius: var(--r-sm);
  background: var(--c-bg-subtle);
  font-size: var(--fs-12);
  outline: none;
  transition: border-color var(--dur-fast), background var(--dur-fast);
}
.search::placeholder {
  color: var(--c-text-tertiary);
}
.search:focus {
  border-color: var(--c-accent);
  background: var(--c-bg-surface);
}

.icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: var(--r-sm);
  color: var(--c-text-tertiary);
}
.icon-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

.list {
  flex: 1 1 auto;
  padding-bottom: var(--s-2);
}

.group {
  padding-top: var(--s-1);
}

.group-head {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 var(--s-3);
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  letter-spacing: 0.02em;
}
.caret {
  opacity: 0.7;
}
.count {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
  color: var(--c-text-disabled);
}

.row-tree {
  position: relative;
  height: var(--h-row-tree);
  padding: 0 var(--pad-row-x);
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: default;
}
.row-tree:hover {
  background: var(--c-bg-hover);
}
.row-tree-active {
  background: var(--c-bg-active);
}
.row-tree-active::before {
  content: "";
  position: absolute;
  left: 0;
  top: 4px;
  bottom: 4px;
  width: 2px;
  border-radius: 1px;
  background: var(--c-accent);
}
.name {
  flex: 1 1 auto;
  font-size: var(--fs-13);
  min-width: 0;
}
.host {
  flex: 0 0 auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

.empty-hint {
  padding: var(--s-2) var(--s-3);
}
.quick-connect {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 28px;
  border: 1px dashed var(--c-border-strong);
  border-radius: var(--r-sm);
  color: var(--c-text-secondary);
  font-size: var(--fs-12);
}
.quick-connect:hover {
  border-color: var(--c-accent);
  color: var(--c-accent);
  background: var(--c-accent-soft);
}
</style>
