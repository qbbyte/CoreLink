<script setup lang="ts">
/**
 * 文件列表的空白/异常状态：通道加载中、通道报错、尚未接入。
 * 三种情况文案不同，但视觉一致，抽出来免得主文件里堆三段结构相似的块。
 */

import { FolderOpen, LoaderCircle } from "lucide-vue-next";

const props = defineProps<{
  status: "idle" | "loading" | "ready" | "error";
  connected: boolean;
  error: string;
}>();
</script>

<template>
  <div v-if="props.status === 'loading'" class="empty-state">
    <LoaderCircle :size="18" :stroke-width="1.5" class="empty-icon spin" />
    <p class="empty-title">正在打开 SFTP 通道</p>
    <p class="empty-note">与终端复用同一条 SSH 连接，不需要二次认证。</p>
  </div>

  <div v-else-if="props.status === 'error'" class="empty-state">
    <FolderOpen :size="18" :stroke-width="1.5" class="empty-icon" />
    <p class="empty-title">SFTP 不可用</p>
    <p class="empty-note">{{ props.error }}</p>
  </div>

  <div v-else class="empty-state">
    <FolderOpen :size="18" :stroke-width="1.5" class="empty-icon" />
    <p class="empty-title">{{ props.connected ? "SFTP 通道未就绪" : "SFTP 通道尚未接入" }}</p>
    <p class="empty-note">
      {{
        props.connected
          ? "重新连接一次即可自动打开文件面板。"
          : "连接会话后自动打开，显示远端目录并支持上传下载。"
      }}
    </p>
  </div>
</template>
