<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount, nextTick } from "vue";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebglAddon } from "@xterm/addon-webgl";
import { SearchAddon } from "@xterm/addon-search";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { readText, writeText } from "@tauri-apps/plugin-clipboard-manager";
import {
  Plug,
  KeyRound,
  Sun,
  Moon,
  Copy,
  ClipboardPaste,
  Eraser,
  Search,
  ChevronUp,
  ChevronDown,
  ArrowDownToLine,
} from "lucide-vue-next";
import "@xterm/xterm/css/xterm.css";
import {
  store,
  type SessionMeta,
  syncSftp,
  resetSftp,
  setTabSession,
  clearTabSession,
  setTabStatus,
  loadCredential,
  saveCredential,
  deleteCredential,
  upsertSession,
  setTermTheme,
  oneLineScript,
} from "../store";

const props = defineProps<{ tabId: string; active: boolean }>();

const hostRef = ref<HTMLDivElement>();
const paneRef = ref<HTMLElement>();
const form = ref({
  host: "",
  port: 22,
  user: "",
  password: "",
  /** 私钥认证时的文件路径与口令 */
  keyPath: "",
  passphrase: "",
});
const busy = ref(false);
const errMsg = ref("");

interface PendingKey {
  host: string;
  port: number;
  fingerprint: string;
  keyType: string;
}
interface MismatchInfo {
  host: string;
  port: number;
  fingerprint: string;
  storedFingerprint: string;
}
const pendingKey = ref<PendingKey | null>(null);
const mismatch = ref<MismatchInfo | null>(null);
/** 上一次点「信任并连接」带出去的指纹，用于识别"确认了却写不进去"的死循环 */
const lastTriedFp = ref("");
/** 是否记住本次密码（写入系统凭据库） */
const remember = ref(false);

let term: Terminal | null = null;
let fit: FitAddon | null = null;
let search: SearchAddon | null = null;
let ro: ResizeObserver | null = null;
let sessionId = "";
let unlistenData: UnlistenFn | null = null;
let unlistenExit: UnlistenFn | null = null;
// 有状态增量解码：跨包截断的多字节 UTF-8 字符不会乱码
let decoder = new TextDecoder("utf-8", { fatal: false });

/** 右键菜单坐标（fixed，相对视口） */
const menu = ref<{ x: number; y: number } | null>(null);
const searchOpen = ref(false);
const searchText = ref("");
const searchInput = ref<HTMLInputElement>();

/** 搜索结果高亮：跟随终端明暗，避免在米黄底上用深色块糊住文字 */
const searchDeco = computed(() =>
  isDark.value
    ? {
        matchBackground: "#2a4463",
        matchBorder: "#4a7bb0",
        activeMatchBackground: "#e5b567",
        activeMatchBorder: "#f5cd7c",
        activeMatchColorOverviewRuler: "#e5b567",
        matchOverviewRuler: "#4a7bb0",
      }
    : {
        matchBackground: "#e8dfc4",
        matchBorder: "#b58900",
        activeMatchBackground: "#f7d68a",
        activeMatchBorder: "#cb4b16",
        activeMatchColorOverviewRuler: "#cb4b16",
        matchOverviewRuler: "#b58900",
      }
);

const meta = computed<SessionMeta | undefined>(() =>
  store.sessions.find((s) => s.id === props.tabId)
);

/** 会话配的是私钥认证就切到私钥形态，否则走密码 */
const authType = computed<"password" | "key">(() =>
  meta.value?.authType === "key" ? "key" : "password"
);

watch(
  () => meta.value,
  async (m) => {
    if (sessionId) return;
    form.value.host = m?.host ?? "";
    form.value.user = m?.user ?? "";
    form.value.port = m?.port ?? 22;
    form.value.keyPath = m?.keyPath ?? "";
    remember.value = !!m?.savePassword;
    // 已托管的密码直接回填，省得每次手输
    form.value.password = "";
    if (m?.savePassword && (m?.authType ?? "password") !== "key") {
      const saved = await loadCredential(m);
      if (saved && !sessionId) form.value.password = saved;
    }
  },
  { immediate: true }
);

/** 点钥匙：切换"记住密码"，并同步到会话配置（重启仍生效） */
async function toggleRemember() {
  const m = meta.value;
  if (!m) return;
  const next = !remember.value;
  remember.value = next;
  try {
    if (next) {
      if (form.value.password) await saveCredential(m, form.value.password);
    } else {
      await deleteCredential(m);
    }
    await upsertSession({ ...m, savePassword: next });
  } catch (e: any) {
    errMsg.value = typeof e === "string" ? e : (e?.message ?? "保存失败");
  }
}

watch(
  () => props.active,
  async (on) => {
    if (!on) return;
    await nextTick();
    fit?.fit();
    term?.focus();
  }
);

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const isDark = computed(() => store.ui.termTheme === "dark");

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

const currentTheme = computed(() => (isDark.value ? DARK_THEME : LIGHT_THEME));

/** 深色靠 4.5 兜底；浅色放宽到 3，避免 xterm 把 Solarized 的柔和色改得面目全非 */
const minContrast = computed(() => (isDark.value ? 4.5 : 3));

function toggleTheme() {
  setTermTheme(isDark.value ? "light" : "dark");
}

watch(
  () => store.ui.termTheme,
  () => {
    if (!term) return;
    term.options.theme = currentTheme.value;
    term.options.minimumContrastRatio = minContrast.value;
  }
);

// 字体/字号改动后要重算字符宽度，否则列数会错位
watch(
  () => store.ui.termFont,
  async (f) => {
    if (!term) return;
    term.options.fontFamily = `"${f.family}",Consolas,ui-monospace,monospace`;
    term.options.fontSize = f.size;
    await nextTick();
    fit?.fit();
  },
  { deep: true }
);

// SFTP 右键「插入路径到终端」：只有活动标签消费，消费完清空避免重复粘贴
watch(
  () => store.ui.termInsertTick,
  () => {
    const text = store.ui.termInsert;
    if (!text || !props.active) return;
    if (!sessionId) {
      errMsg.value = "终端尚未连接，无法插入路径";
      store.ui.termInsert = "";
      return;
    }
    term?.paste(text);
    term?.focus();
    store.ui.termInsert = "";
  }
);

function initTerm() {
  if (!hostRef.value) return;
  term = new Terminal({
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

  fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon());

  // 宽度表升级到 Unicode 11：中文、emoji、零宽字符的列宽才算得准
  const unicode11 = new Unicode11Addon();
  term.loadAddon(unicode11);
  term.unicode.activeVersion = "11";

  search = new SearchAddon();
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
      copySelection();
      return false;
    }
    if (ctrl && ev.shiftKey && ev.code === "KeyV") {
      pasteFromClipboard();
      return false;
    }
    // 有选区时 Ctrl+C 复制，无选区则照常发送 SIGINT
    if (ctrl && !ev.shiftKey && !ev.altKey && ev.code === "KeyC" && term?.hasSelection()) {
      copySelection();
      return false;
    }
    if (ctrl && ev.code === "KeyF") {
      openSearch();
      return false;
    }
    return true;
  });

  term.onData((data) => {
    if (!sessionId) return;
    invoke("pty_input", { id: sessionId, data }).catch(() => {});
  });

  term.onResize(({ cols, rows }) => {
    if (!sessionId) return;
    invoke("pty_resize", { id: sessionId, cols, rows }).catch(() => {});
  });

  ro = new ResizeObserver(() => {
    // 隐藏的标签页尺寸为 0，跳过以免把终端压成 1 列
    if (!props.active) return;
    fit?.fit();
  });
  ro.observe(hostRef.value);
}

/* ---------------- 剪贴板 ---------------- */

async function copySelection() {
  const sel = term?.getSelection() ?? "";
  if (!sel) return;
  try {
    await writeText(sel);
  } catch (e: any) {
    errMsg.value = typeof e === "string" ? e : "复制失败";
  }
}

async function pasteFromClipboard() {
  try {
    const text = await readText();
    // 走 xterm.paste，能尊重远端的 bracketed paste 模式
    if (text) term?.paste(text);
  } catch (e: any) {
    errMsg.value = typeof e === "string" ? e : "读取剪贴板失败";
  }
}

/* ---------------- 终端内搜索 ---------------- */

function openSearch() {
  searchOpen.value = true;
  nextTick(() => {
    searchInput.value?.focus();
    searchInput.value?.select();
  });
}

function closeSearch() {
  searchOpen.value = false;
  term?.focus();
}

function findNext() {
  if (!search || !searchText.value) return;
  search.findNext(searchText.value, { decorations: searchDeco.value });
}

function findPrev() {
  if (!search || !searchText.value) return;
  search.findPrevious(searchText.value, { decorations: searchDeco.value });
}

watch(searchText, () => findNext());

/* ---------------- 右键菜单 ---------------- */

function openMenu(e: MouseEvent) {
  e.preventDefault();
  // 估个尺寸先夹住，避免菜单顶出窗口
  const w = 180;
  const h = 5 * 28 + 10;
  menu.value = {
    x: Math.min(e.clientX, window.innerWidth - w - 8),
    y: Math.min(e.clientY, window.innerHeight - h - 8),
  };
}

function menuAction(a: "copy" | "paste" | "selectAll" | "clear" | "search") {
  menu.value = null;
  if (a === "copy") copySelection();
  else if (a === "paste") pasteFromClipboard();
  else if (a === "selectAll") term?.selectAll();
  else if (a === "clear") term?.clear();
  else openSearch();
  if (a !== "paste") term?.focus();
}

/* ---------------- 拖文件到终端：插入本地绝对路径 ---------------- */

const termHot = ref(false);
const hotBox = ref({ top: 0, height: 0 });
const hotCount = ref(1);
let unlistenDrag: UnlistenFn | null = null;

function insideTerm(pos?: { x: number; y: number }) {
  const el = hostRef.value;
  if (!pos || !el) return false;
  const r = el.getBoundingClientRect();
  // Tauri 给的是物理像素，先换算成 CSS 像素
  const dpr = window.devicePixelRatio || 1;
  const x = pos.x / dpr;
  const y = pos.y / dpr;
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/** 高亮层要精确盖住终端画布，而不是整个面板（工具栏得露着） */
function setHot(on: boolean, count = 1) {
  if (on && hostRef.value && paneRef.value) {
    const r = hostRef.value.getBoundingClientRect();
    const pr = paneRef.value.getBoundingClientRect();
    hotBox.value = { top: r.top - pr.top, height: r.height };
    hotCount.value = count;
  }
  termHot.value = on;
}

/** POSIX 单引号转义：路径里有空格、$、引号都不会被 shell 解释 */
function quotePath(p: string) {
  return `'${p.replace(/'/g, `'\\''`)}'`;
}

function insertPaths(paths: string[]) {
  if (!paths.length) return;
  // 走 paste，远端若开着 bracketed paste 也不会被拆成多次输入
  term?.paste(paths.map(quotePath).join(" ") + " ");
  term?.focus();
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
      if (!sessionId) {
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

/* ---------------- 断线自动重连 ---------------- */

const MAX_RETRY = 3;
const RETRY_DELAY_MS = 3000;
let retryCount = 0;
let retryTimer: number | null = null;
/** 用户主动断开或组件已卸载：此时绝不再自动重连 */
let manualClose = false;
let unmounted = false;

function clearRetryTimer() {
  if (retryTimer !== null) {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
}

/** 已经失败到上限时的收尾提示（终端里留一行灰字，不让用户以为卡住） */
function giveUpRetry(reason: string) {
  retryCount = 0;
  term?.writeln(
    `\r\n\x1b[90m[${reason}，已重试 ${MAX_RETRY} 次仍失败，请手动连接]\x1b[0m`
  );
}

function scheduleRetry(reason: string) {
  if (unmounted || manualClose) return;
  if (retryTimer !== null) return;
  if (retryCount >= MAX_RETRY) {
    giveUpRetry(reason);
    return;
  }
  retryCount += 1;
  const n = retryCount;
  term?.writeln(
    `\r\n\x1b[90m[${reason}，${RETRY_DELAY_MS / 1000}s 后自动重连（${n}/${MAX_RETRY}）]\x1b[0m`
  );
  retryTimer = window.setTimeout(async () => {
    retryTimer = null;
    if (unmounted || manualClose) return;
    await connect(undefined, { auto: true });
  }, RETRY_DELAY_MS);
}

async function connect(acceptFingerprint?: string, opts?: { auto?: boolean }) {
  if (busy.value) return;
  if (!form.value.host.trim()) {
    errMsg.value = "请填写主机地址";
    return;
  }
  // 手动发起的新连接要清掉上一次"主动断开"的标记，否则新会话断线不会自动重连
  if (!opts?.auto) manualClose = false;
  // 自动重连时若内存里没有密码，再从凭据库取一次，避免"记住了密码却重连失败"
  if (
    opts?.auto &&
    authType.value === "password" &&
    !form.value.password &&
    remember.value &&
    meta.value
  ) {
    const saved = await loadCredential(meta.value).catch(() => null);
    if (saved) form.value.password = saved;
  }
  busy.value = true;
  if (!opts?.auto) errMsg.value = "";
  setTabStatus(props.tabId, "connecting");
  // 连接前先按容器算出真实行列，随首包 PTY 申请一起下发，
  // 避免后端先按 32 行建 PTY、fit 完再 resize 造成 vim/htop 首屏闪一下
  let cols = 0;
  let rows = 0;
  try {
    fit?.fit();
    const dim = fit?.proposeDimensions();
    cols = dim?.cols ?? term?.cols ?? 0;
    rows = dim?.rows ?? term?.rows ?? 0;
  } catch {
    // 容器尚不可测时交给后端缺省值
  }
  try {
    const res = await invoke<{ session_id: string; banner: string; fingerprint: string }>(
      "ssh_connect",
      {
        opts: {
          host: form.value.host,
          port: Number(form.value.port) || 22,
          user: form.value.user,
          password: authType.value === "key" ? "" : form.value.password,
          keyPath: authType.value === "key" ? form.value.keyPath : null,
          keyPassphrase: authType.value === "key" ? form.value.passphrase || null : null,
          acceptFingerprint: acceptFingerprint ?? null,
          cols: cols || undefined,
          rows: rows || undefined,
        },
      }
    );
    sessionId = res.session_id;
    setTabSession(props.tabId, sessionId, res.banner);
    // 连上就清零计数，下次断线重新给满 3 次机会
    retryCount = 0;
    manualClose = false;
    clearRetryTimer();

    // 勾了"记住密码"才写凭据库，且只写成功连上的密码（私钥认证不需要）
    if (remember.value && authType.value === "password" && form.value.password) {
      saveCredential(
        {
          id: props.tabId,
          name: meta.value?.name ?? "",
          group: meta.value?.group ?? "",
          host: form.value.host,
          port: Number(form.value.port) || 22,
          user: form.value.user,
        },
        form.value.password
      ).catch(() => {});
    }

    if (unlistenData) unlistenData();
    if (unlistenExit) unlistenExit();

    unlistenData = await listen<{ id: string; data: string }>("pty:data", (e) => {
      if (e.payload.id !== sessionId) return;
      term?.write(decoder.decode(b64ToBytes(e.payload.data), { stream: true }));
    });
    unlistenExit = await listen<{ id: string }>("pty:exit", (e) => {
      if (e.payload.id !== sessionId) return;
      sessionId = "";
      clearTabSession(props.tabId);
      if (unmounted || manualClose) {
        term?.writeln("\r\n\x1b[90m[连接已关闭]\x1b[0m");
        return;
      }
      // 非用户主动断开（网络抖动、服务器踢人、超时）才走自动重连
      scheduleRetry("连接已断开");
    });

    await nextTick();
    if (props.active) {
      fit?.fit();
      term?.focus();
      syncSftp();
    }

    // 登录后自动执行（典型用途：彩色提示符、ls 别名），只作用于当前会话
    const cmd = oneLineScript(store.ui.loginScript);
    if (cmd && sessionId) {
      const sid = sessionId;
      // 压成一行只回显一次；再 clear 一次把回显擦掉，屏幕上只留新的彩色提示符
      const text = store.ui.loginScriptClear ? `${cmd}; clear` : cmd;
      setTimeout(() => {
        if (sessionId === sid) {
          invoke("pty_input", { id: sid, data: text + "\n" }).catch(() => {});
        }
      }, 400);
    }
  } catch (e: any) {
    const err = e as { kind?: string; message?: string } & Record<string, any>;
    const keyIssue = err?.kind === "hostKeyUnknown" || err?.kind === "hostKeyMismatch";
    // 自动重连的中途失败：不弹错误、不刷状态，直接安排下一轮；
    // 主机密钥问题属于安全事件，必须停下来让用户处理
    if (opts?.auto && !keyIssue) {
      if (retryCount < MAX_RETRY) {
        scheduleRetry("重连失败");
      } else {
        setTabStatus(props.tabId, "error");
        errMsg.value = err?.message ?? String(e);
        giveUpRetry("重连失败");
      }
      return;
    }
    setTabStatus(props.tabId, "error");
    if (err?.kind === "hostKeyUnknown") {
      if (lastTriedFp.value && err.fingerprint === lastTriedFp.value) {
        // 已确认过同一指纹却又回到未知状态，说明 known_hosts 没写成功
        errMsg.value = "已确认指纹，但 known_hosts 写入失败（检查目录权限后重试）";
        lastTriedFp.value = "";
      }
      pendingKey.value = {
        host: err.host,
        port: err.port,
        fingerprint: err.fingerprint,
        keyType: err.keyType ?? "未知",
      };
    } else if (err?.kind === "hostKeyMismatch") {
      mismatch.value = {
        host: err.host,
        port: err.port,
        fingerprint: err.fingerprint,
        storedFingerprint: err.storedFingerprint ?? "未知",
      };
    } else {
      errMsg.value = err?.message ?? String(e);
    }
  } finally {
    busy.value = false;
  }
}

async function trustAndConnect() {
  const p = pendingKey.value;
  if (!p) return;
  lastTriedFp.value = p.fingerprint;
  pendingKey.value = null;
  await connect(p.fingerprint);
}

async function forgetAndRetry() {
  const m = mismatch.value;
  if (!m) return;
  await invoke("forget_host", { host: m.host, port: m.port }).catch(() => {});
  mismatch.value = null;
  await connect();
}

function disconnect() {
  if (!sessionId) return;
  manualClose = true;
  clearRetryTimer();
  retryCount = 0;
  invoke("ssh_disconnect", { id: sessionId }).catch(() => {});
  sessionId = "";
  clearTabSession(props.tabId);
  term?.writeln("\r\n\x1b[90m[连接已关闭]\x1b[0m");
}

onMounted(() => {
  initTerm();
  initDragDrop();
});

onBeforeUnmount(() => {
  // 组件销毁（关标签 / 删会话）时兜底断连，避免连接泄漏
  unmounted = true;
  clearRetryTimer();
  if (sessionId) invoke("ssh_disconnect", { id: sessionId }).catch(() => {});
  unlistenData?.();
  unlistenExit?.();
  unlistenDrag?.();
  ro?.disconnect();
  term?.dispose();
  if (store.activeTab === props.tabId) resetSftp();
});
</script>

<template>
  <section ref="paneRef" class="pane" :class="{ 'theme-dark': isDark }">
    <div class="panel-toolbar">
      <span class="panel-title">终端 · {{ meta?.name ?? "会话已删除" }}</span>
      <span class="sep"></span>
      <button class="btn-ghost btn-tiny" :disabled="!sessionId" @click="disconnect">断开</button>
      <span class="grow"></span>
      <button
        class="icon-btn"
        :title="isDark ? '切换为浅色终端' : '切换为深色终端'"
        @click="toggleTheme"
      >
        <component :is="isDark ? Sun : Moon" :size="13" :stroke-width="1.5" />
      </button>
      <span v-if="sessionId" class="enc">已连接</span>
      <span v-else class="enc">{{ store.conn.encoding }}</span>
    </div>

    <div class="connect-bar" :class="{ 'connect-bar-hidden': !!sessionId }">
      <input v-model="form.user" class="f f-user" placeholder="用户名" spellcheck="false" />
      <span class="at">@</span>
      <input v-model="form.host" class="f f-host" placeholder="主机地址" spellcheck="false" />
      <span class="colon">:</span>
      <input
        v-model.number="form.port"
        class="f f-port tabular"
        placeholder="22"
        spellcheck="false"
      />
      <template v-if="authType === 'password'">
        <input
          v-model="form.password"
          type="password"
          class="f f-pwd"
          placeholder="密码"
          @keyup.enter="connect()"
        />
        <button
          class="key-btn"
          :class="{ 'key-on': remember }"
          :title="remember ? '已记住密码（存入系统凭据库），点击取消' : '记住密码（存入系统凭据库）'"
          @click="toggleRemember"
        >
          <KeyRound :size="13" :stroke-width="1.5" />
        </button>
      </template>
      <template v-else>
        <input
          v-model="form.keyPath"
          class="f f-key"
          placeholder="私钥路径"
          spellcheck="false"
        />
        <input
          v-model="form.passphrase"
          type="password"
          class="f f-pass"
          placeholder="私钥口令（可空）"
          @keyup.enter="connect()"
        />
      </template>
      <button class="btn-primary btn-tiny" :disabled="busy" @click="connect()">
        {{ busy ? "连接中…" : "连接" }}
      </button>
    </div>

    <div v-if="errMsg" class="err-bar">
      <span class="ellipsis">{{ errMsg }}</span>
      <button class="err-close" title="关闭" @click="errMsg = ''">×</button>
    </div>

    <div v-if="searchOpen" class="find-bar">
      <Search :size="12" :stroke-width="1.5" class="find-ico" />
      <input
        ref="searchInput"
        v-model="searchText"
        class="find-input"
        placeholder="在终端中查找"
        spellcheck="false"
        @keydown.enter.prevent="($event.shiftKey ? findPrev() : findNext())"
        @keydown.esc.prevent="closeSearch"
      />
      <button class="find-btn" title="上一个（Shift+Enter）" @click="findPrev">
        <ChevronUp :size="12" :stroke-width="1.5" />
      </button>
      <button class="find-btn" title="下一个（Enter）" @click="findNext">
        <ChevronDown :size="12" :stroke-width="1.5" />
      </button>
      <button class="find-btn" title="关闭（Esc）" @click="closeSearch">
        <span class="find-x">×</span>
      </button>
    </div>

    <div ref="hostRef" class="term-host" @contextmenu="openMenu"></div>

    <!-- 拖文件到终端：松手把本地绝对路径粘到提示符后 -->
    <div
      v-if="termHot"
      class="term-drop-hot"
      :style="{ top: hotBox.top + 'px', height: hotBox.height + 'px' }"
    >
      <ArrowDownToLine :size="18" :stroke-width="1.5" class="tdh-ico" />
      <p class="tdh-title">松手插入 {{ hotCount }} 个路径</p>
      <p class="tdh-note">本地绝对路径会粘贴到当前命令后面，不会自动执行</p>
    </div>

    <!-- 右键菜单：复制走系统剪贴板，粘贴尊重远端 bracketed paste -->
    <div v-if="menu" class="ctx-mask" @mousedown.self="menu = null" @contextmenu.prevent>
      <div class="ctx" :style="{ left: menu.x + 'px', top: menu.y + 'px' }">
        <button class="ctx-i" @click="menuAction('copy')">
          <Copy :size="12" :stroke-width="1.5" />
          <span>复制</span>
          <span class="ctx-k">Ctrl+Shift+C</span>
        </button>
        <button class="ctx-i" :disabled="!sessionId" @click="menuAction('paste')">
          <ClipboardPaste :size="12" :stroke-width="1.5" />
          <span>粘贴</span>
          <span class="ctx-k">Ctrl+Shift+V</span>
        </button>
        <button class="ctx-i" @click="menuAction('selectAll')">
          <span class="ctx-ico"></span>
          <span>全选</span>
        </button>
        <button class="ctx-i" @click="menuAction('search')">
          <Search :size="12" :stroke-width="1.5" />
          <span>查找</span>
          <span class="ctx-k">Ctrl+F</span>
        </button>
        <button class="ctx-i" @click="menuAction('clear')">
          <Eraser :size="12" :stroke-width="1.5" />
          <span>清屏</span>
        </button>
      </div>
    </div>

    <!-- 空状态：本标签尚未连接 -->
    <div v-if="!sessionId" class="empty-mask">
      <div class="empty-card">
        <Plug :size="20" :stroke-width="1.5" class="empty-icon" />
        <p class="empty-title">{{ meta ? "尚未连接" : "会话已删除" }}</p>
        <p class="empty-note">
          {{ meta ? "填好密码后点击连接，或直接回车。" : "关闭该标签即可。" }}
        </p>
      </div>
    </div>

    <!-- 首次连接：TOFU 确认 -->
    <div v-if="pendingKey" class="hk-mask" @click.self="pendingKey = null">
      <div class="hk-card">
        <div class="hk-head">
          <span class="hk-dot warn"></span>
          <span class="hk-title">首次连接该主机</span>
        </div>
        <div class="hk-body">
          <div class="hk-row">
            <span class="hk-k">主机</span>
            <span class="hk-v mono">{{ pendingKey.host }}:{{ pendingKey.port }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">密钥类型</span>
            <span class="hk-v mono">{{ pendingKey.keyType }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">指纹</span>
            <span class="hk-v mono fp">{{ pendingKey.fingerprint }}</span>
          </div>
          <p class="hk-note">
            请与服务器管理员核对指纹。信任后写入 known_hosts，后续指纹变化将被直接阻断。
          </p>
        </div>
        <div class="hk-foot">
          <button class="btn-ghost btn-tiny" @click="pendingKey = null">取消</button>
          <button class="btn-primary btn-tiny" @click="trustAndConnect">信任并连接</button>
        </div>
      </div>
    </div>

    <!-- 指纹变化：强制阻断 -->
    <div v-else-if="mismatch" class="hk-mask">
      <div class="hk-card">
        <div class="hk-head">
          <span class="hk-dot danger"></span>
          <span class="hk-title danger-text">主机密钥已变化，连接已阻断</span>
        </div>
        <div class="hk-body">
          <div class="hk-row">
            <span class="hk-k">主机</span>
            <span class="hk-v mono">{{ mismatch.host }}:{{ mismatch.port }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">已保存</span>
            <span class="hk-v mono fp">{{ mismatch.storedFingerprint }}</span>
          </div>
          <div class="hk-row">
            <span class="hk-k">本次提供</span>
            <span class="hk-v mono fp">{{ mismatch.fingerprint }}</span>
          </div>
          <p class="hk-note">
            可能原因：服务器重装、密钥轮换，或中间人攻击。确认无误后才能移除旧记录重新信任。
          </p>
        </div>
        <div class="hk-foot">
          <button class="btn-ghost btn-tiny" @click="mismatch = null">取消</button>
          <button class="btn-danger btn-tiny" @click="forgetAndRetry">移除旧记录并重连</button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pane {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  min-width: 0;
  background: var(--c-bg-surface);
}
.sep {
  width: 1px;
  height: 12px;
  background: var(--c-border-subtle);
}
.enc {
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.icon-btn {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.icon-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}

.btn-tiny {
  height: 22px;
  padding: 0 var(--s-2);
  border-radius: var(--r-xs);
  font-size: var(--fs-11);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
  flex: 0 0 auto;
}
.btn-ghost {
  border: 1px solid var(--c-border-strong);
  color: var(--c-text-secondary);
  background: transparent;
}
.btn-ghost:hover:not(:disabled) {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.btn-ghost:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.btn-primary {
  background: var(--c-accent);
  color: #fff;
}
.btn-primary:hover:not(:disabled) {
  background: var(--c-accent-hover);
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.connect-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  flex: 0 0 auto;
  overflow: hidden;
}
.connect-bar-hidden {
  display: none;
}
.f {
  height: 24px;
  min-width: 44px;
  padding: 0 6px;
  border: 1px solid var(--c-border-subtle);
  border-radius: var(--r-xs);
  background: var(--c-bg-surface);
  font-size: var(--fs-12);
  outline: none;
}
.f:focus {
  border-color: var(--c-accent);
}
.f-user {
  flex: 0 1 84px;
}
.f-host {
  flex: 1 1 130px;
}
.f-port {
  flex: 0 0 48px;
  text-align: right;
}
.f-pwd {
  flex: 1 1 110px;
}
.f-key {
  flex: 1 1 130px;
}
.f-pass {
  flex: 0 1 96px;
}
.at,
.colon {
  color: var(--c-text-tertiary);
  font-size: var(--fs-12);
}

/* 记住密码：22px 图标位，激活时变强调色，不占连接栏宽度 */
.key-btn {
  flex: 0 0 auto;
  width: 22px;
  height: 24px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.key-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.key-on {
  color: var(--c-accent);
  background: var(--c-accent-soft);
}

/* 错误单独一条，不挤在表单里被省略号吃掉 */
.err-bar {
  display: flex;
  align-items: center;
  gap: var(--s-2);
  height: 26px;
  padding: 0 var(--pad-panel-x);
  border-bottom: 1px solid rgba(207, 34, 46, 0.18);
  background: var(--c-danger-soft);
  font-size: var(--fs-11);
  color: var(--c-danger);
  flex: 0 0 auto;
}
.err-close {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  line-height: 14px;
  border-radius: var(--r-xs);
  color: var(--c-danger);
  font-size: 14px;
}
.err-close:hover {
  background: rgba(207, 34, 46, 0.12);
}

.term-host {
  flex: 1 1 auto;
  min-height: 0;
  padding: 8px 0 6px 12px;
  overflow: hidden;
  background: #fdf6e3;
}

/* ---------------- 拖文件到终端 ---------------- */
.term-drop-hot {
  position: absolute;
  left: 0;
  right: 0;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  border: 1px dashed var(--c-accent);
  background: var(--c-accent-soft);
  pointer-events: none;
  text-align: center;
}
.tdh-ico {
  color: var(--c-accent);
}
.tdh-title {
  margin: 0;
  font-size: var(--fs-12);
  color: var(--c-text-secondary);
}
.tdh-note {
  margin: 0;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}

/* ---------------- 终端内查找 ---------------- */
.find-bar {
  display: flex;
  align-items: center;
  gap: 4px;
  height: 32px;
  padding: 0 var(--s-2) 0 var(--s-3);
  border-bottom: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
  flex: 0 0 auto;
}
.find-ico {
  flex: 0 0 auto;
  color: var(--c-text-tertiary);
}
.find-input {
  flex: 1 1 auto;
  min-width: 0;
  height: 22px;
  padding: 0 6px;
  border: 1px solid var(--c-border-strong);
  border-radius: var(--r-xs);
  background: var(--c-bg-surface);
  font-size: var(--fs-12);
  outline: none;
}
.find-input:focus {
  border-color: var(--c-accent);
}
.find-btn {
  flex: 0 0 auto;
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: var(--r-xs);
  color: var(--c-text-tertiary);
}
.find-btn:hover {
  background: var(--c-bg-hover);
  color: var(--c-text-primary);
}
.find-x {
  font-size: 14px;
  line-height: 1;
}

/* ---------------- 右键菜单 ---------------- */
.ctx-mask {
  position: fixed;
  inset: 0;
  z-index: 40;
}
.ctx {
  position: fixed;
  width: 180px;
  padding: 4px;
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-md);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 8px 24px rgba(28, 42, 66, 0.16);
}
.ctx-i {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  height: 28px;
  padding: 0 8px;
  border-radius: var(--r-xs);
  font-size: var(--fs-12);
  color: var(--c-text-primary);
  text-align: left;
}
.ctx-i:hover:not(:disabled) {
  background: var(--c-accent-soft);
  color: var(--c-accent);
}
.ctx-i:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}
.ctx-ico {
  width: 12px;
}
.ctx-k {
  margin-left: auto;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
/* 细滚动条，别把终端挤出一块白边 */
.term-host :deep(.xterm-viewport)::-webkit-scrollbar {
  width: 10px;
}
.term-host :deep(.xterm-viewport)::-webkit-scrollbar-thumb {
  background: rgba(107, 122, 143, 0.28);
  border: 3px solid transparent;
  background-clip: content-box;
  border-radius: 6px;
}
.term-host :deep(.xterm-viewport)::-webkit-scrollbar-thumb:hover {
  background: rgba(107, 122, 143, 0.45);
  background-clip: content-box;
}
.term-host :deep(.xterm-viewport)::-webkit-scrollbar-track {
  background: transparent;
}

/* ---------------- 深色终端：只染终端画布，外围仍是浅色 UI ---------------- */
.theme-dark .term-host {
  background: #0f1419;
}
.theme-dark .term-host :deep(.xterm-viewport)::-webkit-scrollbar-thumb {
  background: rgba(214, 221, 230, 0.22);
  background-clip: content-box;
}
.theme-dark .term-host :deep(.xterm-viewport)::-webkit-scrollbar-thumb:hover {
  background: rgba(214, 221, 230, 0.38);
  background-clip: content-box;
}
/* 空状态压在深色画布上，文字要换成浅色 */
.theme-dark .empty-icon {
  color: #46525f;
}
.theme-dark .empty-title {
  color: #c7d0da;
}
.theme-dark .empty-note {
  color: #7c8899;
}

/* ---------------- 空状态 ---------------- */
.empty-mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 var(--s-4);
  transform: translateY(6%);
  pointer-events: none;
}
.empty-card {
  text-align: center;
  color: var(--c-text-tertiary);
}
.empty-icon {
  color: var(--c-text-disabled);
}
.empty-title {
  margin: 8px 0 4px;
  font-size: var(--fs-13);
  color: var(--c-text-secondary);
}
.empty-note {
  margin: 0;
  font-size: var(--fs-11);
}

/* ---------------- 主机密钥确认层 ---------------- */
.hk-mask {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(238, 242, 248, 0.6);
  -webkit-backdrop-filter: blur(6px);
  backdrop-filter: blur(6px);
  z-index: 5;
}
.hk-card {
  width: 420px;
  max-width: calc(100% - 48px);
  background: var(--glass-bg-elevated);
  -webkit-backdrop-filter: var(--glass-blur-strong);
  backdrop-filter: var(--glass-blur-strong);
  border-radius: var(--r-lg);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 0 0 1px var(--glass-border),
    0 8px 32px rgba(28, 42, 66, 0.14);
  overflow: hidden;
}
.hk-head {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 40px;
  padding: 0 var(--pad-dialog-x);
  border-bottom: 1px solid var(--c-border-subtle);
}
.hk-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.hk-dot.warn {
  background: var(--c-warning);
}
.hk-dot.danger {
  background: var(--c-danger);
}
.hk-title {
  font-size: var(--fs-13);
  font-weight: 600;
}
.danger-text {
  color: var(--c-danger);
}
.hk-body {
  padding: var(--pad-dialog-y) var(--pad-dialog-x);
}
.hk-row {
  display: flex;
  align-items: baseline;
  gap: var(--s-3);
  padding: 3px 0;
}
.hk-k {
  flex: 0 0 60px;
  font-size: var(--fs-11);
  color: var(--c-text-tertiary);
}
.hk-v {
  font-size: var(--fs-12);
  color: var(--c-text-primary);
  word-break: break-all;
}
.mono {
  font-family: var(--f-mono);
}
.fp {
  font-size: var(--fs-11);
  color: var(--c-text-secondary);
}
.hk-note {
  margin: var(--s-3) 0 0;
  font-size: var(--fs-11);
  line-height: 1.6;
  color: var(--c-text-tertiary);
}
.hk-foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--s-2);
  padding: 10px var(--pad-dialog-x);
  border-top: 1px solid var(--c-border-subtle);
  background: var(--c-bg-subtle);
}
.btn-danger {
  border: 1px solid rgba(207, 34, 46, 0.4);
  color: var(--c-danger);
  background: transparent;
}
.btn-danger:hover {
  background: var(--c-danger-soft);
}
</style>
