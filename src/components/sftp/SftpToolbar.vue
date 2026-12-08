<script setup lang="ts">
/**
 * SFTP 面板顶部工具条：上传 / 下载 / 新建 / 重命名 / 删除 / 刷新。
 * 纯展示，可用状态由父组件算好传进来。
 */

import {
  ArrowDownToLine,
  ArrowUpToLine,
  FolderPlus,
  PencilLine,
  RefreshCw,
  Trash2,
} from "lucide-vue-next";

defineProps<{
  ready: boolean;
  hasSelection: boolean;
}>();

const emit = defineEmits<{
  upload: [];
  download: [];
  mkdir: [];
  rename: [];
  remove: [];
  refresh: [];
}>();
</script>

<template>
  <div class="panel-toolbar">
    <span class="panel-title">SFTP</span>
    <span class="dot" :class="ready ? 'dot-online' : 'dot-offline'"></span>
    <span class="grow"></span>
    <button class="icon-btn" title="上传文件" :disabled="!ready" @click="emit('upload')">
      <ArrowUpToLine :size="13" :stroke-width="1.5" />
    </button>
    <button class="icon-btn" title="下载所选" :disabled="!ready || !hasSelection" @click="emit('download')">
      <ArrowDownToLine :size="13" :stroke-width="1.5" />
    </button>
    <button class="icon-btn" title="新建文件夹" :disabled="!ready" @click="emit('mkdir')">
      <FolderPlus :size="13" :stroke-width="1.5" />
    </button>
    <button class="icon-btn" title="重命名" :disabled="!ready || !hasSelection" @click="emit('rename')">
      <PencilLine :size="13" :stroke-width="1.5" />
    </button>
    <button class="icon-btn" title="删除" :disabled="!ready || !hasSelection" @click="emit('remove')">
      <Trash2 :size="13" :stroke-width="1.5" />
    </button>
    <button class="icon-btn" title="刷新" :disabled="!ready" @click="emit('refresh')">
      <RefreshCw :size="13" :stroke-width="1.5" />
    </button>
  </div>
</template>
