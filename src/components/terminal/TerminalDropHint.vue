<script setup lang="ts">
/**
 * 拖文件悬停在终端上时的高亮层：精确盖住画布，四角留出工具条。
 */
import { ArrowDownToLine } from "lucide-vue-next";

defineProps<{
  top: number;
  height: number;
  count: number;
}>();
</script>

<template>
  <div class="term-drop-hot" :style="{ top: top + 'px', height: height + 'px' }">
    <ArrowDownToLine :size="18" :stroke-width="1.5" class="tdh-ico" />
    <p class="tdh-title">松手插入 {{ count }} 个路径</p>
    <p class="tdh-note">本地绝对路径会粘贴到当前命令后面，不会自动执行</p>
  </div>
</template>
