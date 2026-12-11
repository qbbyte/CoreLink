<script setup lang="ts">
/**
 * 联想的灰色尾巴：纯展示，位置由 `useTerminalSuggest` 算好传进来。
 *
 * 用绝对定位叠在终端上而不是写进 xterm 缓冲区 —— 写缓冲区会污染滚动历史和复制内容，
 * 而且远端回显一刷新就没了。
 */

defineProps<{
  /** 相对终端容器的像素位置（光标所在单元格） */
  left: number;
  top: number;
  height: number;
  text: string;
  fontFamily: string;
  fontSize: number;
  dark: boolean;
  /** 候选总数与当前序号（0 起）：多于 1 条时才显示 `2/3` 角标 */
  count?: number;
  index?: number;
}>();
</script>

<template>
  <span
    class="suggest-ghost"
    :class="{ 'is-dark': dark }"
    :style="{
      left: `${left}px`,
      top: `${top}px`,
      height: `${height}px`,
      fontFamily,
      fontSize: `${fontSize}px`,
    }"
    aria-hidden="true"
    ><span class="sug-text">{{ text }}</span
    ><span v-if="count && count > 1" class="sug-count"
      >{{ (index ?? 0) + 1 }}/{{ count }}</span
    ></span
  >
</template>

<style scoped>
.suggest-ghost {
  position: absolute;
  z-index: 4;
  display: flex;
  align-items: center;
  max-width: calc(100% - 4px);
  overflow: hidden;
  white-space: pre;
  pointer-events: none;
  user-select: none;
  color: rgba(28, 36, 48, 0.34);
  letter-spacing: 0.2px;
}
.suggest-ghost.is-dark {
  color: rgba(214, 221, 230, 0.36);
}
.sug-text {
  white-space: pre;
}
/* 候选角标：只在有多个候选时出现，别抢灰字的注意力 */
.sug-count {
  align-self: center;
  margin-left: 6px;
  padding: 0 4px;
  font-family: "Inter", "PingFang SC", system-ui, sans-serif;
  font-size: 9px;
  line-height: 13px;
  letter-spacing: 0;
  white-space: pre;
  border-radius: 3px;
  color: rgba(28, 36, 48, 0.42);
  background: rgba(28, 36, 48, 0.07);
}
.is-dark .sug-count {
  color: rgba(214, 221, 230, 0.45);
  background: rgba(214, 221, 230, 0.1);
}
</style>
