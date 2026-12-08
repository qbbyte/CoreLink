/**
 * 单个标签的 xterm 实例：创建、addon 装配、主题与字体同步、尺寸观察、销毁。
 *
 * 这里只关心「终端本身」，不碰连接状态 —— 需要 sessionId 的地方走 `getSessionId`，
 * 由组件把当前会话 id 递进来。这样拆出去之后，连接与重连逻辑可以独立演进。
 */

import type { Ref, ShallowRef } from "vue";
import { computed, nextTick, onBeforeUnmount, onMounted, watch } from "vue";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebglAddon } from "@xterm/addon-webgl";
import { SearchAddon } from "@xterm/addon-search";
import "@xterm/xterm/css/xterm.css";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ptyInput, ptyResize } from "../../api/ssh";
import { setTermTheme, store } from "../../store";

/** 深色终端：深灰底而非纯黑，降低眩光；暖白前景避免冷白发刺 */
const DARK_THEME = {
  background: "#0f1419",
  foreground: "#d6dde6",
  cursor: "#6cb6ff",
  cursorAccent: "#0f1419",
  selectionBackground: "#2a4463",
  black: "#2a2f36",
  red: "#f07178",
  green: "#8bd49c",
  yellow: "#e5b567",
  blue: "#6cb6ff",
  magenta: "#c792ea",
  cyan: "#4ec9b0",
  white: "#d6dde6",
  brightBlack: "#6b7785",
  brightRed: "#ff8b92",
  brightGreen: "#a5e6b8",
  brightYellow: "#f5cd7c",
  brightBlue: "#8ecbff",
  brightMagenta: "#dbb0f5",
  brightCyan: "#7ce0cc",
  brightWhite: "#f0f4f8",
};

/** Solarized Light：米黄纸感底 #fdf6e3，正文用 base00，靠色相分工而非亮度 */
const LIGHT_THEME = {
  background: "#fdf6e3",
  // 官方 base00 #657b83 在米黄底上只有 4.1:1，深一档到 base01 才过 4.5
  foreground: "#586e75",
  cursor: "#268bd2",
  cursorAccent: "#fdf6e3",
  selectionBackground: "#eee8d5",
  black: "#073642",
  red: "#dc322f",
  green: "#859900",
  yellow: "#b58900",
  blue: "#268bd2",
  magenta: "#d33682",
  cyan: "#2aa198",
  white: "#eee8d5",
  // bright 系列在浅底上要压暗才有对比；官方 color15 等于背景色，会直接隐形，这里改用 base01
  brightBlack: "#002b36",
  brightRed: "#cb4b16",
  brightGreen: "#586e75",
  brightYellow: "#657b83",
  brightBlue: "#839496",
  brightMagenta: "#6c71c4",
  brightCyan: "#93a1a1",
  brightWhite: "#586e75",
};

export interface TerminalRefs {
  term: ShallowRef<Terminal | null>;
  fit: ShallowRef<FitAddon | null>;
  search: ShallowRef<SearchAddon | null>;
}

export function useTerminalInstance(opts: {
  hostRef: Ref<HTMLDivElement | undefined>;
  refs: TerminalRefs;
  /** 当前标签是否可见：隐藏标签尺寸为 0，不能 fit */
  isActive: () => boolean;
  getSessionId: () => string;
  onCopy: () => void;
  onPaste: () => void;
  onOpenSearch: () => void;
  onError: (msg: string) => void;
}) {
  const { hostRef, refs } = opts;

  let ro: ResizeObserver | null = null;

  const isDark = computed(() => store.ui.termTheme === "dark");
  const currentTheme = computed(() => (isDark.value ? DARK_THEME : LIGHT_THEME));
  /** 深色靠 4.5 兜底；浅色放宽到 3，避免 xterm 把 Solarized 的柔和色改得面目全非 */
  const minContrast = computed(() => (isDark.value ? 4.5 : 3));

  function toggleTheme() {
    setTermTheme(isDark.value ? "light" : "dark");
  }

  function initTerm() {
    if (!hostRef.value) return;
    const term = new Terminal({
      // Windows 自带 Cascadia Mono，优于回退到 Consolas；JetBrains Mono 装了就优先用
      fontFamily: `"${store.ui.termFont.family}",Consolas,ui-monospace,monospace`,
      fontSize: store.ui.termFont.size,
      fontWeight: "400",
      fontWeightBold: "600",
      lineHeight: 1.5,
      letterSpacing: 0.2,
      cursorBlink: true,
      // 浅色背景下 1px 竖线光标几乎看不见，改成实心块
      cursorStyle: "block",
      cursorInactiveStyle: "outline",
      scrollback: 10000,
      allowProposedApi: true,
      // 自动把过淡的 ANSI 色提亮到可读，避免灰字糊在底上
      minimumContrastRatio: minContrast.value,
      drawBoldTextInBrightColors: true,
      theme: currentTheme.value,
    });

    const fit = new FitAddon();
    term.loadAddon(fit);
    // Tauri webview 不实现 window.open，默认 handler 点了没反应，
    // 得显式交给系统浏览器。只放行 http/https：终端输出里的链接不可信，
    // 不让 file:// 或自定义 scheme 顺着这条路上桌。
    term.loadAddon(
      new WebLinksAddon((_event, uri) => {
        if (!/^https?:\/\//i.test(uri)) return;
        void openUrl(uri).catch(() => {});
      })
    );

    // 宽度表升级到 Unicode 11：中文、emoji、零宽字符的列宽才算得准
    const unicode11 = new Unicode11Addon();
    term.loadAddon(unicode11);
    term.unicode.activeVersion = "11";

    const search = new SearchAddon();
    term.loadAddon(search);

    term.open(hostRef.value);
    fit.fit();

    // 大量输出时 DOM 渲染会掉帧，优先用 WebGL；拿不到上下文就静默回退
    try {
      const webgl = new WebglAddon();
      webgl.onContextLoss(() => {
        webgl.dispose();
      });
      term.loadAddon(webgl);
    } catch {
      // 显卡/驱动不支持时保持 Canvas/DOM 渲染，不影响使用
    }

    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== "keydown") return true;
      const ctrl = ev.ctrlKey || ev.metaKey;
      // Ctrl+Shift+C/V：终端的复制粘贴标准键位
      if (ctrl && ev.shiftKey && ev.code === "KeyC") {
        opts.onCopy();
        return false;
      }
      if (ctrl && ev.shiftKey && ev.code === "KeyV") {
        opts.onPaste();
        return false;
      }
      // 有选区时 Ctrl+C 复制，无选区则照常发送 SIGINT
      if (ctrl && !ev.shiftKey && !ev.altKey && ev.code === "KeyC" && term.hasSelection()) {
        opts.onCopy();
        return false;
      }
      if (ctrl && ev.code === "KeyF") {
        opts.onOpenSearch();
        return false;
      }
      return true;
    });

    term.onData((data) => {
      const id = opts.getSessionId();
      if (!id) return;
      ptyInput(id, data).catch(() => {});
    });

    term.onResize(({ cols, rows }) => {
      const id = opts.getSessionId();
      if (!id) return;
      ptyResize(id, cols, rows).catch(() => {});
    });

    ro = new ResizeObserver(() => {
      // 隐藏的标签页尺寸为 0，跳过以免把终端压成 1 列
      if (!opts.isActive()) return;
      refs.fit.value?.fit();
    });
    ro.observe(hostRef.value);

    refs.term.value = term;
    refs.fit.value = fit;
    refs.search.value = search;
  }

  /** 面板尺寸或字体变化后重算行列；调用方一般不需要自己 nextTick */
  async function refit() {
    await nextTick();
    refs.fit.value?.fit();
  }

  watch(
    () => store.ui.termTheme,
    () => {
      const term = refs.term.value;
      if (!term) return;
      term.options.theme = currentTheme.value;
      term.options.minimumContrastRatio = minContrast.value;
    }
  );

  // 字体/字号改动后要重算字符宽度，否则列数会错位
  watch(
    () => store.ui.termFont,
    async (f) => {
      const term = refs.term.value;
      if (!term) return;
      term.options.fontFamily = `"${f.family}",Consolas,ui-monospace,monospace`;
      term.options.fontSize = f.size;
      await refit();
    },
    { deep: true }
  );

  // SFTP 右键「插入路径到终端」：只有活动标签消费，消费完清空避免重复粘贴
  watch(
    () => store.ui.termInsertTick,
    () => {
      const text = store.ui.termInsert;
      if (!text || !opts.isActive()) return;
      if (!opts.getSessionId()) {
        opts.onError("终端尚未连接，无法插入路径");
        store.ui.termInsert = "";
        return;
      }
      refs.term.value?.paste(text);
      refs.term.value?.focus();
      store.ui.termInsert = "";
    }
  );

  onMounted(() => initTerm());

  onBeforeUnmount(() => {
    ro?.disconnect();
    refs.term.value?.dispose();
    refs.term.value = null;
    refs.fit.value = null;
    refs.search.value = null;
  });

  return { isDark, toggleTheme, initTerm, refit };
}
