<script setup lang="ts">
import { computed } from "vue";
import { Plug, Plus } from "lucide-vue-next";
import TerminalView from "./TerminalView.vue";
import { store } from "../store";

const tabs = computed(() => store.tabs);

function newSession() {
  store.ui.editing = null;
  store.ui.newSessionOpen = true;
}
</script>

<template>
  <section class="panel work">
    <!-- 每个标签一份独立终端与独立 SSH 会话，切换只改可见性 -->
    <TerminalView
      v-for="t in tabs"
      :key="t.id"
      v-show="t.id === store.activeTab"
      class="term-layer"
      :tab-id="t.id"
      :active="t.id === store.activeTab"
    />

    <div v-if="!tabs.length" class="empty-mask">
      <div class="empty-card">
        <Plug :size="20" :stroke-width="1.5" class="empty-icon" />
        <p class="empty-title">还没有打开会话</p>
        <p class="empty-note">在左侧点一个会话打开标签，再填密码连接；也可以用快捷键。</p>
        <button class="empty-cta" @click="newSession">
          <Plus :size="13" :stroke-width="1.5" />
          新建会话
          <kbd>Ctrl T</kbd>
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.work {
  position: relative;
  min-width: 0;
  overflow: hidden;
}
.term-layer {
  position: absolute;
  inset: 0;
}
.empty-mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding-top: var(--s-6);
  pointer-events: none;
}
.empty-card {
  text-align: center;
  color: var(--c-text-tertiary);
}
.empty-icon {
  color: var(--c-text-disabled);
}
.empty-title {
  margin: 8px 0 4px;
  font-size: var(--fs-13);
  color: var(--c-text-secondary);
}
.empty-note {
  margin: 0;
  font-size: var(--fs-11);
}

/* 空态里直接给入口：新手不会先去找左边那一列小字 */
.empty-cta {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  margin-top: 14px;
  padding: 0 10px 0 12px;
  border-radius: var(--r-sm);
  background: var(--c-accent);
  color: #fff;
  font-size: var(--fs-12);
  transition: background var(--dur-fast) var(--ease);
}
.empty-cta:hover {
  background: var(--c-accent-hover);
}
.empty-cta kbd {
  font: inherit;
  font-size: 10px;
  padding: 1px 5px;
  border-radius: var(--r-xs);
  background: rgba(255, 255, 255, 0.22);
  letter-spacing: 0.02em;
}
</style>
