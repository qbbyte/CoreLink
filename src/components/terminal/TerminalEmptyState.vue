<script setup lang="ts">
/**
 * 未连接 / 会话已删除时的空状态，压在终端画布上但不吃鼠标事件。
 */
import { Plug } from "lucide-vue-next";

defineProps<{ hasMeta: boolean }>();
</script>

<template>
  <div class="empty-mask">
    <div class="empty-card">
      <Plug :size="20" :stroke-width="1.5" class="empty-icon" />
      <p class="empty-title">{{ hasMeta ? "尚未连接" : "会话已删除" }}</p>
      <p class="empty-note">
        {{ hasMeta ? "填好密码后点击连接，或直接回车。" : "关闭该标签即可。" }}
      </p>
    </div>
  </div>
</template>
