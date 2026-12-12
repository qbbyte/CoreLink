/**
 * 面板尺寸拖拽：分隔条 → CSS 变量 → localStorage。
 *
 * 三个分隔条（会话侧栏 / SFTP / 抽屉）共用这一套逻辑：pointer 事件 +
 * rAF 节流，拖拽结果直接写到 `.grid-shell` 的内联 CSS 变量上。
 *
 * 为什么不进 store：尺寸只影响绘制，不进响应式系统就不会触发组件重渲染，
 * 拖动时帧率更稳；也避免拖一下就产生几十次 store 通知。
 *
 * 存的值为 0 表示「没自定义」，此时按 CSS 里的默认值走，窗口缩放还能自适。
 */

import { onBeforeUnmount, onMounted, ref, type Ref } from "vue";

const STORAGE_KEY = "coreterm:layout";

export type ResizerAxis = "x" | "y";

export interface ResizerOptions {
  /** 横向拖动改宽度，纵向改高度 */
  axis: ResizerAxis;
  /** 写到 `.grid-shell` 上的 CSS 变量名 */
  cssVar: string;
  /** 最小尺寸，px */
  min: number;
  /** 上限按当前视口实时算 */
  max: () => number;
  /** 贴右侧 / 底部的面板：往左 / 往上拖是变大 */
  invert?: boolean;
  /** localStorage 里的键名，0 表示用回默认值 */
  key: string;
}

export type Layout = Record<string, number>;

export function readLayout(): Layout {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const data = raw ? JSON.parse(raw) : null;
    return data && typeof data === "object" ? (data as Layout) : {};
  } catch {
    return {};
  }
}

function patchLayout(patch: Layout) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readLayout(), ...patch }));
  } catch {
    // 隐私模式下写不进去；拖拽本身仍然有效，只是记不住
  }
}

function gridShell(): HTMLElement | null {
  return document.querySelector<HTMLElement>(".grid-shell");
}

/** 读某个面板当前的实际像素宽，供别的分隔条算上限 */
export function paneWidth(selector: string): number {
  const el = document.querySelector(selector);
  return el ? el.getBoundingClientRect().width : 0;
}

/** 启动时把上次的尺寸写回去，vars 是 key → CSS 变量名 */
export function applyLayout(layout: Layout, vars: Record<string, string>) {
  const shell = gridShell();
  if (!shell) return;
  for (const [key, cssVar] of Object.entries(vars)) {
    const size = layout[key];
    if (size && size > 0) shell.style.setProperty(cssVar, `${size}px`);
  }
}

export function useResizer(el: Ref<HTMLElement | null>, opts: ResizerOptions) {
  const dragging = ref(false);

  let startPos = 0;
  let startSize = 0;
  let frame = 0;
  let pending = 0;
  let resizeFrame = 0;

  /**
   * 量当前尺寸。
   *
   * 不能直接 getComputedStyle 读自定义属性：浏览器返回的是 `clamp(180px,18vw,260px)`
   * 这种原文，parseFloat 得到 NaN。插一个同尺寸的探针元素量一遍最准，
   * 而且天然跟随窗口缩放后的实际值。
   */
  function measure(): number {
    const shell = gridShell();
    if (!shell) return opts.min;
    const probe = document.createElement("div");
    probe.style.position = "absolute";
    probe.style.visibility = "hidden";
    probe.style.pointerEvents = "none";
    probe.style.width = opts.axis === "x" ? `var(${opts.cssVar})` : "0";
    probe.style.height = opts.axis === "x" ? "0" : `var(${opts.cssVar})`;
    shell.appendChild(probe);
    const rect = probe.getBoundingClientRect();
    const size = opts.axis === "x" ? rect.width : rect.height;
    probe.remove();
    return size > 0 ? size : opts.min;
  }

  function write(size: number) {
    gridShell()?.style.setProperty(opts.cssVar, `${size}px`);
  }

  /**
   * 窗口变小后，拖拽写下的像素值可能已经超过当前上限：1600 宽时把工具面板
   * 拖到 780，再缩到 1200，终端就只剩 364 —— 内联值不会跟着窗口重算，CSS 里的
   * clamp() 只在没拖过时生效。这里把内联值夹回 [min, max()]。
   */
  function clampToViewport() {
    const shell = gridShell();
    if (!shell || !shell.style.getPropertyValue(opts.cssVar)) return;
    const size = measure();
    const clamped = Math.round(Math.min(opts.max(), Math.max(opts.min, size)));
    if (clamped !== Math.round(size)) write(clamped);
  }

  function onViewportResize() {
    if (resizeFrame) return;
    resizeFrame = requestAnimationFrame(() => {
      resizeFrame = 0;
      clampToViewport();
    });
  }

  function onDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    startPos = opts.axis === "x" ? e.clientX : e.clientY;
    startSize = measure();
    dragging.value = true;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    document.body.classList.add(opts.axis === "x" ? "is-col-resizing" : "is-row-resizing");
  }

  function onMove(e: PointerEvent) {
    if (!dragging.value) return;
    const pos = opts.axis === "x" ? e.clientX : e.clientY;
    const delta = pos - startPos;
    const raw = startSize + (opts.invert ? -delta : delta);
    pending = Math.round(Math.min(opts.max(), Math.max(opts.min, raw)));
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      write(pending);
    });
  }

  function finish() {
    if (!dragging.value) return;
    dragging.value = false;
    document.body.classList.remove("is-col-resizing", "is-row-resizing");
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
      write(pending);
    }
    patchLayout({ [opts.key]: Math.round(measure()) });
  }

  /** 双击回到 CSS 里定义的默认尺寸（窗口缩放时还能跟着自适应） */
  function onDblClick() {
    gridShell()?.style.removeProperty(opts.cssVar);
    patchLayout({ [opts.key]: 0 });
  }

  onMounted(() => {
    const node = el.value;
    if (!node) return;
    node.addEventListener("pointerdown", onDown);
    node.addEventListener("pointermove", onMove);
    node.addEventListener("pointerup", finish);
    node.addEventListener("pointercancel", finish);
    node.addEventListener("dblclick", onDblClick);
    window.addEventListener("resize", onViewportResize);
    /* 上次的尺寸可能是在更大的窗口里拖的；rAF 之后跑，等 App 把存盘值写回内联变量 */
    onViewportResize();
  });

  onBeforeUnmount(() => {
    const node = el.value;
    if (!node) return;
    node.removeEventListener("pointerdown", onDown);
    node.removeEventListener("pointermove", onMove);
    node.removeEventListener("pointerup", finish);
    node.removeEventListener("pointercancel", finish);
    node.removeEventListener("dblclick", onDblClick);
    window.removeEventListener("resize", onViewportResize);
    if (resizeFrame) cancelAnimationFrame(resizeFrame);
  });

  return { dragging };
}
