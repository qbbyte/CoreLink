/**
 * 从系统拖文件进 SFTP 面板。
 *
 * 两点容易踩：拖拽坐标是物理像素（要除 devicePixelRatio）才和面板矩形可比；
 * 落点目录在松手那一刻定格，否则用户中途切目录会把文件传到意想不到的地方。
 */

import type { Ref } from "vue";
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { store, uploadPaths } from "../../store";
import { localStat } from "../../api/local";
import type { LocalFileInfo } from "../../types";

export interface PendingDrop {
  /** 松手时所在的远端目录 */
  dir: string;
  items: LocalFileInfo[];
}

export function useDragUpload(rootRef: Ref<HTMLElement | undefined>) {
  /** 拖拽悬停在本面板上时高亮 */
  const dropHot = ref(false);
  /** 松手后待确认的批次 */
  const pendingDrop = ref<PendingDrop | null>(null);

  /** 拖拽坐标是物理像素，换算成 CSS 像素再和面板矩形比 */
  function insidePanel(pos?: { x: number; y: number }) {
    const el = rootRef.value;
    if (!pos || !el) return false;
    const r = el.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const x = pos.x / dpr;
    const y = pos.y / dpr;
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  }

  let unlistenDrag: UnlistenFn | null = null;

  onMounted(async () => {
    try {
      unlistenDrag = await getCurrentWebview().onDragDropEvent(async (e) => {
        const p = e.payload;
        if (p.type === "leave") {
          dropHot.value = false;
          return;
        }
        if (store.sftp.status !== "ready") {
          dropHot.value = false;
          return;
        }
        const inside = insidePanel(p.position);
        if (p.type === "enter" || p.type === "over") {
          dropHot.value = inside;
          return;
        }
        if (p.type === "drop") {
          dropHot.value = false;
          if (!inside || !p.paths.length) return;
          try {
            const items = await localStat(p.paths);
            pendingDrop.value = { dir: store.sftp.remotePath, items };
          } catch {
            // 取不到本地信息就不弹，避免上传到错误假设
          }
        }
      });
    } catch {
      // 浏览器预览环境没有 Tauri 拖拽事件，忽略
    }
  });

  onBeforeUnmount(() => {
    unlistenDrag?.();
  });

  const dropFiles = computed(() => (pendingDrop.value?.items ?? []).filter((i) => !i.dir));
  const dropDirs = computed(() => (pendingDrop.value?.items ?? []).filter((i) => i.dir));
  const dropTotal = computed(() => dropFiles.value.reduce((s, i) => s + i.size, 0));

  /** 确认后才真正写远端；文件夹与不存在的项一并跳过 */
  async function confirmDrop(): Promise<void> {
    const p = pendingDrop.value;
    pendingDrop.value = null;
    if (!p) return;
    const paths = p.items.filter((i) => !i.dir && i.exists).map((i) => i.path);
    if (!paths.length) return;
    await uploadPaths(paths);
  }

  function cancelDrop() {
    pendingDrop.value = null;
  }

  return { dropHot, pendingDrop, confirmDrop, cancelDrop };
}
