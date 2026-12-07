<script setup lang="ts">
import { onMounted } from "vue";
import TitleBar from "./components/TitleBar.vue";
import ActivityBar from "./components/ActivityBar.vue";
import SessionSidebar from "./components/SessionSidebar.vue";
import TerminalPane from "./components/TerminalPane.vue";
import SftpPane from "./components/SftpPane.vue";
import TransferDrawer from "./components/TransferDrawer.vue";
import StatusBar from "./components/StatusBar.vue";
import NewSessionDialog from "./components/NewSessionDialog.vue";
import { loadSessions, initTransferEvents } from "./store";

onMounted(() => {
  loadSessions();
  initTransferEvents();
});
</script>

<template>
  <div class="app-backdrop">
    <div class="grid-shell">
      <TitleBar class="area-title" />
      <ActivityBar class="area-act" />
      <SessionSidebar class="area-side" />
      <TerminalPane class="area-work" />
      <SftpPane class="area-sftp" />
      <TransferDrawer class="area-drawer" />
      <StatusBar class="area-status" />
    </div>
    <NewSessionDialog />
  </div>
</template>
