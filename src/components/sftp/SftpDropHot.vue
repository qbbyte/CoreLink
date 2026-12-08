<script setup lang="ts">
/**
 * 拖拽悬停提示：只在真正落在面板上时出现，松手前不写任何远端数据。
 */

import { ArrowDownToLine } from "lucide-vue-next";
import { store } from "../../store";
</script>

<template>
  <div class="drop-hot">
    <ArrowDownToLine :size="20" :stroke-width="1.5" class="drop-ico" />
    <p class="drop-title">松手即上传到</p>
    <p class="drop-path mono">{{ store.sftp.remotePath || "/" }}</p>
  </div>
</template>
