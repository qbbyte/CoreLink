<script setup lang="ts">
/**
 * 远端目录列表：列头 + 文件行 + 加载/空/错误提示。
 * 选中态直接读 `store.sftp.selected`，所以右键菜单与工具栏天然同步。
 *
 * 行走虚拟滚动：远端目录动辄几千个文件，全量 `v-for` 会在切目录时卡住主线程。
 * 只有可视区（上下各多 8 行）真正进 DOM，滚动时只改窗口的 translateY。
 */

import { LoaderCircle } from "lucide-vue-next";
import { computed, watch } from "vue";

import { useVirtualList } from "../../composables/useVirtualList";
import { fmtSize, fmtTime, listDir, openPreview, store, type RemoteEntry } from "../../store";
import { iconOf } from "./fileIcon";

const emit = defineEmits<{
  contextmenu: [event: MouseEvent, entry: RemoteEntry];
}>();

/** 行高以 tokens.css 的 --h-row-file 为准，读不到才用兜底值，避免 JS/CSS 各说各话导致错位 */
function cssPx(name: string, fallback: number) {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = Number.parseFloat(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
const ROW_H = cssPx("--h-row-file", 26);

const entries = computed(() => store.sftp.entries);
const { el, slice, offsetY, bodyH, onScroll, resetScroll } = useVirtualList<RemoteEntry>(
  entries,
  ROW_H,
  8
);

// 进新目录回到顶部；同一目录刷新（上传完重列）保持原位
watch(
  () => store.sftp.remotePath,
  () => resetScroll()
);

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

  <div ref="el" class="scroll-y rows" @scroll.passive="onScroll">
    <div class="v-body" :style="{ height: `${bodyH}px` }">
      <div class="v-win" :style="{ transform: `translateY(${offsetY}px)` }">
        <div
          v-for="e in slice"
          :key="e.path"
          class="row-file"
          :class="{ 'row-on': store.sftp.selected[0] === e.path }"
          tabindex="0"
          @click="selectRow(e)"
          @focus="selectRow(e)"
          @dblclick="openEntry(e)"
          @keydown.enter.self="openEntry(e)"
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
      </div>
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
