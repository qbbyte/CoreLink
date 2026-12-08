<script setup lang="ts">
/**
 * 底部抽屉外壳：一行业务区，两个页签共用。
 *
 * 传输队列和资源监控都是"当前这条连接的运行态"，天然同区：
 * 复用同一个 `--h-drawer` 行高、同一个 Ctrl+J 开关、同一个内容区，
 * 切页只换里面的组件，不额外占布局。
 */

import { computed } from "vue";
import { ChevronDown } from "lucide-vue-next";

import { store } from "../store";
import PortPanel from "./ports/PortPanel.vue";
import SysPanel from "./sys/SysPanel.vue";
import TransferDrawer from "./TransferDrawer.vue";

const tab = computed(() => store.ui.drawerTab);
const running = computed(
  () => store.transfers.filter((t) => t.status === "running").length
);
</script>

<template>
  <section v-if="store.ui.drawerOpen" class="panel drawer-shell">
    <div class="tabs">
      <button
        class="tab"
        :class="{ on: tab === 'transfer' }"
        @click="store.ui.drawerTab = 'transfer'"
      >
        传输队列
        <span v-if="running" class="badge tabular">{{ running }}</span>
      </button>
      <button
        class="tab"
        :class="{ on: tab === 'sys' }"
        @click="store.ui.drawerTab = 'sys'"
      >
        资源监控
      </button>
      <button
        class="tab"
        :class="{ on: tab === 'ports' }"
        @click="store.ui.drawerTab = 'ports'"
      >
        端口占用
      </button>
      <span class="grow"></span>
      <button class="fold" title="收起（Ctrl+J）" @click="store.ui.drawerOpen = false">
        <ChevronDown :size="14" :stroke-width="1.5" />
      </button>
    </div>

    <TransferDrawer v-if="tab === 'transfer'" class="dcell" embedded />
    <SysPanel v-else-if="tab === 'sys'" class="dcell" />
    <PortPanel v-else class="dcell" />
  </section>
</template>

<style scoped>
.drawer-shell {
  border-top: 1px solid var(--c-border-subtle);
  border-left: 1px solid var(--c-border-subtle);
}

.tabs {
  display: flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
  height: 30px;
  padding: 0 var(--s-2);
  border-bottom: 1px solid var(--c-border-subtle);
}

.tab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 22px;
  padding: 0 var(--s-2);
  border-radius: var(--r-xs);
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.tab:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.on {
  background: var(--c-accent-soft);
  color: var(--c-accent);
  font-weight: 600;
}

.badge {
  height: 15px;
  min-width: 15px;
  padding: 0 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px;
  background: var(--c-bg-surface);
  color: var(--c-accent);
  font-size: 10px;
  line-height: 1;
}

.fold {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.fold:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

/* 三页共用同一块内容区，高度撑满、内部各自滚动。
   类名不能叫 .pane —— 那是终端面板的命名空间，terminal.css 给它挂了
   position: absolute; inset: 0，塞进抽屉会把整个界面盖住。 */
.dcell {
  flex: 1 1 auto;
  min-height: 0;
}
</style>
