<script setup lang="ts">
/**
 * SFTP 面板：工具栏 + 路径条 + 目录列表 + 五类弹层（右键菜单 / 拖拽确认 / 覆盖确认 / 文本预览 / 端口转发）。
 *
 * 只做装配与状态汇总，具体逻辑在 sftp/ 下：
 *   usePathBar.ts     面包屑与路径直达
 *   useDragUpload.ts  系统拖拽上传
 *   useFileActions.ts 选中、新建、重命名、删除、右键菜单
 *   *                 Sftp*.vue 为展示层子组件
 * 样式统一在 sftp/sftp.css，选择器带 `.sftp` / `.cf` / `.ctx` 前缀。
 */

import { computed, ref } from "vue";
import { refreshDir, resolveUpload, store } from "../store";
import ForwardDialog from "./sftp/ForwardDialog.vue";
import SftpConflictDialog from "./sftp/SftpConflictDialog.vue";
import SftpContextMenu from "./sftp/SftpContextMenu.vue";
import SftpDropConfirm from "./sftp/SftpDropConfirm.vue";
import SftpDropHot from "./sftp/SftpDropHot.vue";
import SftpEditRow from "./sftp/SftpEditRow.vue";
import SftpEmptyState from "./sftp/SftpEmptyState.vue";
import SftpFileList from "./sftp/SftpFileList.vue";
import SftpPathBar from "./sftp/SftpPathBar.vue";
import SftpPreviewDialog from "./sftp/SftpPreviewDialog.vue";
import SftpToolbar from "./sftp/SftpToolbar.vue";
import { useDragUpload } from "./sftp/useDragUpload";
import { useFileActions, type EditingState } from "./sftp/useFileActions";

const rootRef = ref<HTMLElement>();
const connected = computed(() => store.conn.status === "online");
const ready = computed(() => store.sftp.status === "ready");

const { dropHot, pendingDrop, confirmDrop, cancelDrop } = useDragUpload(rootRef);

const {
  selectedEntry,
  editing,
  busy,
  ctx,
  startMkdir,
  startRename,
  cancelEdit,
  commitEdit,
  doDelete,
  doDownload,
  doUpload,
  doUploadDir,
  openCtx,
  closeCtx,
  ctxAction,
} = useFileActions();

/** v-if 收窄到模板里不一定生效，给输入行一个恒非空的模型 */
const editingValue = computed<EditingState>(
  () => editing.value ?? { mode: "mkdir", value: "" }
);
</script>

<template>
  <aside ref="rootRef" class="panel sftp">
    <SftpToolbar
      :ready="ready"
      :connected="connected"
      :has-selection="!!selectedEntry"
      @upload="doUpload"
      @upload-dir="doUploadDir"
      @download="doDownload"
      @mkdir="startMkdir"
      @rename="startRename"
      @remove="doDelete"
      @refresh="refreshDir"
      @tunnel="store.forwardOpen = true"
    />

    <template v-if="ready">
      <SftpPathBar />

      <SftpEditRow
        v-if="editing"
        :model-value="editingValue"
        :busy="busy"
        @update:model-value="editing = $event"
        @submit="commitEdit"
        @cancel="cancelEdit"
      />

      <SftpFileList @contextmenu="openCtx" />

      <div class="sftp-foot">
        <span class="dim">{{ store.sftp.entries.length }} 项</span>
      </div>
    </template>

    <SftpEmptyState
      v-else
      :status="store.sftp.status"
      :connected="connected"
      :error="store.sftp.error"
    />

    <SftpContextMenu
      v-if="ctx"
      :menu="ctx"
      :connected="connected"
      :ready="ready"
      @action="ctxAction"
      @close="closeCtx"
    />

    <!-- 拖拽悬停提示：只在真正落在面板上时出现 -->
    <SftpDropHot v-if="dropHot" />

    <!-- 拖拽落点确认：目标目录在松手时定格，确认后才真正写远端 -->
    <SftpDropConfirm
      v-if="pendingDrop"
      :pending="pendingDrop"
      @confirm="confirmDrop"
      @cancel="cancelDrop"
    />

    <!-- 同名覆盖确认：覆盖会丢原文件，必须显式点头 -->
    <SftpConflictDialog
      @skip="resolveUpload('skip')"
      @overwrite="resolveUpload('overwrite')"
      @close="store.sftp.pendingUpload = null"
    />

    <!-- 文本预览：双击文件或右键「查看内容」打开，只读 -->
    <SftpPreviewDialog v-if="store.sftp.preview || store.sftp.previewLoading" />

    <!-- 端口转发：本地 -L 与动态 -D，规则跑在 Rust 侧 -->
    <ForwardDialog v-if="store.forwardOpen" />
  </aside>
</template>
