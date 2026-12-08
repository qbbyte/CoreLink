/**
 * 把本地文件拖进终端：松手时把绝对路径（单引号转义）粘到当前提示符后面。
 *
 * 高亮层要精确盖住终端画布而不是整个面板 —— 工具条得露着，
 * 所以用 hostRef 与 paneRef 两个矩形相减算位置。
 */

import type { Ref } from "vue";
import { onBeforeUnmount, onMounted, ref } from "vue";
import type { Terminal } from "@xterm/xterm";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";

/** POSIX 单引号转义：路径里有空格、$、引号都不会被 shell 解释 */
function quotePath(p: string) {
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

export function useTerminalDrop(opts: {
  hostRef: Ref<HTMLDivElement | undefined>;
  paneRef: Ref<HTMLElement | undefined>;
  term: Ref<Terminal | null>;
  isConnected: () => boolean;
}) {
  const termHot = ref(false);
  const hotBox = ref({ top: 0, height: 0 });
  const hotCount = ref(1);
  let unlistenDrag: UnlistenFn | null = null;

  function insideTerm(pos?: { x: number; y: number }) {
    const el = opts.hostRef.value;
    if (!pos || !el) return false;
    const r = el.getBoundingClientRect();
    // Tauri 给的是物理像素，先换算成 CSS 像素
    const dpr = window.devicePixelRatio || 1;
    const x = pos.x / dpr;
    const y = pos.y / dpr;
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  function setHot(on: boolean, count = 1) {
    const host = opts.hostRef.value;
    const pane = opts.paneRef.value;
    if (on && host && pane) {
      const r = host.getBoundingClientRect();
      const pr = pane.getBoundingClientRect();
      hotBox.value = { top: r.top - pr.top, height: r.height };
      hotCount.value = count;
    }
    termHot.value = on;
  }

  function insertPaths(paths: string[]) {
    if (!paths.length) return;
    // 走 paste，远端若开着 bracketed paste 也不会被拆成多次输入
    opts.term.value?.paste(paths.map(quotePath).join(" ") + " ");
    opts.term.value?.focus();
  }

  async function initDragDrop() {
    try {
      unlistenDrag = await getCurrentWebview().onDragDropEvent((e) => {
        const p = e.payload;
        if (p.type === "leave") {
          termHot.value = false;
          return;
        }
        // 没连上就没有 shell 可插入，别给假希望
        if (!opts.isConnected()) {
          termHot.value = false;
          return;
        }
        if (p.type === "enter") {
          setHot(insideTerm(p.position), p.paths.length);
          return;
        }
        if (p.type === "over") {
          setHot(insideTerm(p.position), hotCount.value);
          return;
        }
        if (p.type === "drop") {
          const inside = insideTerm(p.position);
          termHot.value = false;
          if (!inside) return;
          insertPaths(p.paths);
        }
      });
    } catch {
      // 浏览器预览环境没有 Tauri 拖拽事件
    }
  }

  onMounted(() => void initDragDrop());
  onBeforeUnmount(() => unlistenDrag?.());

  return { termHot, hotBox, hotCount };
}
