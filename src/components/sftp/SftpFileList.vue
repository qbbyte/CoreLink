<script setup lang="ts">
/**
 * 远端目录列表：列头 + 文件行 + 加载/空/错误提示。
 * 选中态直接读 `store.sftp.selected`，所以右键菜单与工具栏天然同步。
 */

import { LoaderCircle } from "lucide-vue-next";
import { fmtSize, fmtTime, listDir, openPreview, store, type RemoteEntry } from "../../store";
import { iconOf } from "./fileIcon";

const emit = defineEmits<{
  contextmenu: [event: MouseEvent, entry: RemoteEntry];
}>();

function selectRow(e: RemoteEntry) {
  store.sftp.selected = [e.path];
}

/** 双击：目录进下一层，文件直接看内容 */
function openEntry(e: RemoteEntry) {
  if (e.dir) listDir(e.path);
  else void openPreview(e);
}
</script>

<template>
  <div class="col-head">
    <span class="c-name">名称</span>
    <span class="c-size">大小</span>
    <span class="c-mtime">修改时间</span>
  </div>

  <div class="scroll-y rows">
    <div
      v-for="e in store.sftp.entries"
      :key="e.path"
      class="row-file"
      :class="{ 'row-on': store.sftp.selected[0] === e.path }"
      @click="selectRow(e)"
      @dblclick="openEntry(e)"
      @contextmenu="emit('contextmenu', $event, e)"
    >
      <span class="c-name namecell">
        <component
          :is="iconOf(e).icon"
          :size="14"
          :stroke-width="1.5"
          class="ficon"
          :style="{ color: iconOf(e).color }"
        />
        <span class="ellipsis">{{ e.name }}</span>
      </span>
      <span class="c-size tabular dim">{{ e.dir ? "—" : fmtSize(e.size) }}</span>
      <span class="c-mtime tabular dim">{{ fmtTime(e.mtime) }}</span>
    </div>

    <div v-if="store.sftp.loading" class="hint">
      <LoaderCircle :size="13" :stroke-width="1.5" class="spin" />
      <span>读取中…</span>
    </div>
    <div v-else-if="!store.sftp.entries.length" class="hint">空目录</div>

    <div v-if="store.sftp.error" class="err-row">
      <span class="ellipsis">{{ store.sftp.error }}</span>
      <button class="mini-btn" @click="store.sftp.error = ''">知道了</button>
    </div>
  </div>
</template>
