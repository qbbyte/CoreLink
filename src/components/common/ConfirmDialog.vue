<script setup lang="ts">
/**
 * 应用内确认块：替掉原生 `confirm()`。
 *
 * 原生对话框在 WebView 里是系统样式，与整套玻璃弹窗两个语言，也没法把
 * 「哪台机器、哪个目录」排版清楚。这里只做一件事：列清后果，二选一。
 * 默认焦点压在「取消」上 —— 危险操作不该一个回车就执行，所以「取消」标了
 * `data-autofocus`，由 ModalDialog 在打开时聚焦。
 */

import ModalDialog from "./ModalDialog.vue";

withDefaults(
  defineProps<{
    open: boolean;
    title: string;
    detail?: string;
    confirmText?: string;
  }>(),
  { detail: "", confirmText: "删除" }
);

const emit = defineEmits<{ confirm: []; cancel: [] }>();
</script>

<template>
  <ModalDialog
    :open="open"
    width="360px"
    :z-index="120"
    role="alertdialog"
    :aria-label="title"
    class="modal-card-round"
    @close="emit('cancel')"
  >
    <div class="cfd">
      <div class="cfd-title">{{ title }}</div>
      <p v-if="detail" class="cfd-detail">{{ detail }}</p>
      <div class="cfd-foot">
        <button class="btn-ghost" data-autofocus @click="emit('cancel')">取消</button>
        <button class="btn-primary cf-danger" @click="emit('confirm')">{{ confirmText }}</button>
      </div>
    </div>
  </ModalDialog>
</template>

<style scoped>
/* 外壳（遮罩、卡片、层级、Esc、焦点圈定）走 components/common/ModalDialog.vue，
   这里只留内容排布；类名加 d 后缀避开 sftp 的 .cf/.cf-mask */
.cfd {
  display: flex;
  flex-direction: column;
  gap: var(--s-2);
  padding: 18px var(--pad-dialog-x) 16px;
}
.cfd-title {
  font-size: var(--fs-14);
  font-weight: 600;
  line-height: 1.45;
}
.cfd-detail {
  margin: 0;
  font-size: var(--fs-12);
  line-height: 1.65;
  color: var(--c-text-secondary);
  overflow-wrap: anywhere;
}
.cfd-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--s-2);
  margin-top: var(--s-2);
}
/* 实心红按钮走 --c-danger-solid：深色 / 夜色下 --c-danger 是亮红，压白字只有 2:1 */
.cf-danger {
  background: var(--c-danger-solid);
  color: #fff;
}
.cf-danger:hover {
  filter: brightness(1.12);
}
</style>
