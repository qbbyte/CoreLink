<script setup lang="ts">
/**
 * 终端右键菜单。坐标是 fixed、相对视口，由父组件夹好边界再传进来。
 */
import { ClipboardPaste, Copy, Eraser, History, Radio, Search, Zap } from "lucide-vue-next";
import type { MenuAction } from "./useTerminalMenu";

defineProps<{
  menu: { x: number; y: number };
  connected: boolean;
}>();

const emit = defineEmits<{ close: []; action: [action: MenuAction] }>();
</script>

<template>
  <div class="tctx-mask" @mousedown.self="emit('close')" @contextmenu.prevent>
    <div class="tctx" :style="{ left: menu.x + 'px', top: menu.y + 'px' }">
      <button class="ctx-i" @click="emit('action', 'copy')">
        <Copy :size="12" :stroke-width="1.5" />
        <span>复制</span>
        <span class="ctx-k">Ctrl+Shift+C</span>
      </button>
      <button class="ctx-i" :disabled="!connected" @click="emit('action', 'paste')">
        <ClipboardPaste :size="12" :stroke-width="1.5" />
        <span>粘贴</span>
        <span class="ctx-k">Ctrl+Shift+V</span>
      </button>
      <button class="ctx-i" @click="emit('action', 'selectAll')">
        <span class="ctx-ico"></span>
        <span>全选</span>
      </button>
      <button class="ctx-i" @click="emit('action', 'search')">
        <Search :size="12" :stroke-width="1.5" />
        <span>查找</span>
        <span class="ctx-k">Ctrl+F</span>
      </button>
      <button class="ctx-i" @click="emit('action', 'clear')">
        <Eraser :size="12" :stroke-width="1.5" />
        <span>清屏</span>
      </button>
      <span class="ctx-sep"></span>
      <button class="ctx-i" @click="emit('action', 'history')">
        <History :size="12" :stroke-width="1.5" />
        <span>命令历史</span>
        <span class="ctx-k">Ctrl+Shift+H</span>
      </button>
      <button class="ctx-i" @click="emit('action', 'snippets')">
        <Zap :size="12" :stroke-width="1.5" />
        <span>快捷命令…</span>
      </button>
      <button class="ctx-i" :disabled="!connected" @click="emit('action', 'broadcast')">
        <Radio :size="12" :stroke-width="1.5" />
        <span>命令广播</span>
      </button>
    </div>
  </div>
</template>
