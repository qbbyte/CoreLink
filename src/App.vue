<script setup lang="ts">
import { onMounted, onBeforeUnmount } from "vue";
import TitleBar from "./components/TitleBar.vue";
import ActivityBar from "./components/ActivityBar.vue";
import SessionSidebar from "./components/SessionSidebar.vue";
import TerminalPane from "./components/TerminalPane.vue";
import SftpPane from "./components/SftpPane.vue";
import TransferDrawer from "./components/TransferDrawer.vue";
import StatusBar from "./components/StatusBar.vue";
import NewSessionDialog from "./components/NewSessionDialog.vue";
import SettingsDialog from "./components/SettingsDialog.vue";
import { store, loadSessions, initTransferEvents, closeTab } from "./store";

function onKeydown(e: KeyboardEvent) {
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
  window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div class="app-backdrop">
    <div class="grid-shell" :data-drawer="store.ui.drawerOpen ? 'on' : 'off'">
      <TitleBar class="area-title" />
      <ActivityBar class="area-act" />
      <SessionSidebar class="area-side" />
      <TerminalPane class="area-work" />
      <SftpPane class="area-sftp" />
      <TransferDrawer class="area-drawer" />
      <StatusBar class="area-status" />
    </div>
    <NewSessionDialog />
    <SettingsDialog />
  </div>
</template>
