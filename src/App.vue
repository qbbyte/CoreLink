<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from "vue";
import TitleBar from "./components/TitleBar.vue";
import ActivityBar from "./components/ActivityBar.vue";
import SessionSidebar from "./components/SessionSidebar.vue";
import TerminalPane from "./components/TerminalPane.vue";
import SftpPane from "./components/SftpPane.vue";
import DrawerShell from "./components/DrawerShell.vue";
import StatusBar from "./components/StatusBar.vue";
import NewSessionDialog from "./components/NewSessionDialog.vue";
import SettingsDialog from "./components/SettingsDialog.vue";
import { store, loadSessions, initTransferEvents, closeTab } from "./store";
import { applyLayout, paneWidth, readLayout, useResizer } from "./composables/useResizer";

const sideHandle = ref<HTMLElement | null>(null);
const sftpHandle = ref<HTMLElement | null>(null);
const drawerHandle = ref<HTMLElement | null>(null);

/* 上限都留 380 给终端：拖到终端放不下一行就没意义了 */
const { dragging: sideDragging } = useResizer(sideHandle, {
  axis: "x",
  cssVar: "--w-side",
  min: 180,
  max: () => {
    // 窄窗下文件面板是浮层，不占列，别把它算进上限
    const sftp = window.innerWidth <= 1100 ? 0 : paneWidth(".area-sftp");
    return Math.max(240, Math.min(440, window.innerWidth - 48 - sftp - 380));
  },
  key: "side",
});

const { dragging: sftpDragging } = useResizer(sftpHandle, {
  axis: "x",
  cssVar: "--w-sftp",
  min: 260,
  max: () =>
    Math.max(320, Math.min(560, window.innerWidth - 48 - paneWidth(".area-side") - 380)),
  invert: true,
  key: "sftp",
});

const { dragging: drawerDragging } = useResizer(drawerHandle, {
  axis: "y",
  cssVar: "--h-drawer-h",
  min: 120,
  max: () => Math.max(160, window.innerHeight - 36 - 24 - 220),
  invert: true,
  key: "drawer",
});

function onKeydown(e: KeyboardEvent) {
  // Esc 只用来收起窄窗的文件浮层；没开浮层时不拦，留给终端里的 vim 之类
  if (e.key === "Escape") {
    if (store.ui.sftpOpen) {
      e.preventDefault();
      store.ui.sftpOpen = false;
    }
    return;
  }
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (k === "t") {
    e.preventDefault();
    store.ui.editing = null;
    store.ui.newSessionOpen = true;
  } else if (k === "w") {
    e.preventDefault();
    if (store.activeTab) closeTab(store.activeTab);
  } else if (k === "j") {
    e.preventDefault();
    store.ui.drawerOpen = !store.ui.drawerOpen;
  }
}

onMounted(() => {
  loadSessions();
  initTransferEvents();
  // 布局尺寸必须在 .grid-shell 挂上去之后再写
  applyLayout(readLayout(), {
    side: "--w-side",
    sftp: "--w-sftp",
    drawer: "--h-drawer-h",
  });
  window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div class="app-backdrop">
    <div
      class="grid-shell"
      :data-drawer="store.ui.drawerOpen ? 'on' : 'off'"
      :data-sftp="store.ui.sftpOpen ? 'on' : 'off'"
    >
      <TitleBar class="area-title" />
      <ActivityBar class="area-act" />
      <SessionSidebar class="area-side" />
      <TerminalPane class="area-work" />
      <SftpPane class="area-sftp" />
      <DrawerShell class="area-drawer" />
      <StatusBar class="area-status" />

      <!-- 窄窗文件浮层：点空白处收起 -->
      <div
        v-if="store.ui.sftpOpen"
        class="sftp-scrim"
        @click="store.ui.sftpOpen = false"
      ></div>

      <!-- 三个分隔条：绝对定位压在网格线上，不参与网格分布 -->
      <div
        ref="sideHandle"
        class="resizer resizer-col area-resizer-side"
        :class="{ 'is-dragging': sideDragging }"
        title="拖动调整侧栏宽度，双击恢复默认"
      ></div>
      <div
        ref="sftpHandle"
        class="resizer resizer-col area-resizer-sftp"
        :class="{ 'is-dragging': sftpDragging }"
        title="拖动调整文件面板宽度，双击恢复默认"
      ></div>
      <div
        ref="drawerHandle"
        class="resizer resizer-row area-resizer-drawer"
        :class="{ 'is-dragging': drawerDragging }"
        title="拖动调整抽屉高度，双击恢复默认"
      ></div>
    </div>
    <NewSessionDialog />
    <SettingsDialog />
  </div>
</template>
