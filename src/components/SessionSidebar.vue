<script setup lang="ts">
import { ref, computed, watch, nextTick } from "vue";
import { Plus, ChevronDown, Link, Pencil, Trash2 } from "lucide-vue-next";
import { store, groupsOf, openSession, deleteSession } from "../store";

const q = ref("");
const searchRef = ref<HTMLInputElement>();

// 图标栏点「会话」时把焦点送进搜索框
watch(
  () => store.ui.searchFocusTick,
  async () => {
    await nextTick();
    searchRef.value?.focus();
    searchRef.value?.select();
  }
);

const groups = computed(() => {
  const kw = q.value.trim().toLowerCase();
  const list = kw
    ? store.sessions.filter(
        (s) =>
          s.name.toLowerCase().includes(kw) ||
          s.host.toLowerCase().includes(kw) ||
          s.user.toLowerCase().includes(kw)
      )
    : store.sessions;
  return groupsOf(list);
});

function createNew() {
  store.ui.editing = null;
  store.ui.newSessionOpen = true;
}

function edit(id: string) {
  const s = store.sessions.find((x) => x.id === id);
  if (!s) return;
  store.ui.editing = { ...s };
  store.ui.newSessionOpen = true;
}

async function remove(id: string, name: string) {
  if (!confirm(`删除会话「${name}」？该操作不可撤销。`)) return;
  await deleteSession(id);
}
</script>

<template>
  <aside class="panel session-side">
    <div class="panel-toolbar">
      <input ref="searchRef" v-model="q" class="search" placeholder="搜索会话 / 主机" spellcheck="false" />
      <button class="icon-btn" title="新建会话" @click="createNew">
        <Plus :size="13" :stroke-width="1.5" />
      </button>
    </div>

    <div class="scroll-y list">
      <template v-if="groups.length">
        <div v-for="g in groups" :key="g.name" class="group">
          <div class="group-head">
            <ChevronDown class="caret" :size="10" :stroke-width="1.5" />
            <span>{{ g.name }}</span>
            <span class="count">{{ g.sessions.length }}</span>
          </div>
          <div
            v-for="s in g.sessions"
            :key="s.id"
            class="row-tree"
            :class="{ 'row-tree-active': s.id === store.activeId }"
            @click="openSession(s)"
          >
            <span class="dot" :class="s.id === store.activeId ? 'dot-online' : 'dot-offline'"></span>
            <span class="ellipsis name">{{ s.name }}</span>
            <span class="host tabular">{{ s.user }}@{{ s.host }}</span>
            <span class="row-actions">
              <button class="mini" title="编辑" @click.stop="edit(s.id)">
                <Pencil :size="11" :stroke-width="1.5" />
              </button>
              <button class="mini" title="删除" @click.stop="remove(s.id, s.name)">
                <Trash2 :size="11" :stroke-width="1.5" />
              </button>
            </span>
          </div>
        </div>
      </template>

      <div v-else class="empty">
        <template v-if="!store.sessionsLoaded">正在读取会话…</template>
        <template v-else-if="q">没有匹配的会话</template>
        <template v-else>还没有任何会话，先新建一个</template>
      </div>

      <div class="hint-row">
        <button class="quick-connect" @click="createNew">
          <Link :size="12" :stroke-width="1.5" />
          新建会话
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
/* 类名不能再叫 .sidebar：uno 里同名 shortcut 带 `w-260px`，
   会把列宽写死、拖不动的正是这一条。宽度统一交给 grid 的 --w-side。 */
.session-side {
  border-right: 1px solid var(--c-border-subtle);
  container-type: inline-size;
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
  flex: 0 1 auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-actions {
  display: none;
  gap: 2px;
  flex: 0 0 auto;
}
.row-tree:hover .row-actions {
  display: flex;
}
.row-tree:hover .host {
  display: none;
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

.empty {
  padding: var(--s-6) var(--s-3) var(--s-2);
  text-align: center;
  font-size: var(--fs-12);
  color: var(--c-text-tertiary);
  line-height: 1.6;
}

.hint-row {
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

@container (max-width: 220px) {
  .host {
    display: none;
  }
}
</style>
