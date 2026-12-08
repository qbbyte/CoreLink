import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";

export type ConnStatus = "offline" | "connecting" | "online" | "error";

export interface SessionMeta {
  id: string;
  name: string;
  group: string;
  host: string;
  port: number;
  user: string;
  /** 是否把密码存入系统凭据库 */
  savePassword?: boolean;
  /** 认证方式：password（默认）| key */
  authType?: "password" | "key";
  /** 私钥认证时的私钥文件路径 */
  keyPath?: string;
}

export interface TransferTask {
  id: string;
  name: string;
  dir: "up" | "down";
  target: string;
  size: number;
  transferred: number;
  speed: number;
  status: "running" | "failed" | "done";
  error?: string;
}

export interface RemoteEntry {
  name: string;
  path: string;
  dir: boolean;
  link: boolean;
  size: number;
  /** unix 秒，0 表示服务端未提供 */
  mtime: number;
  perm: string;
}


export const store = reactive({
  /** 全部来自本地 sessions.json，无内置数据 */
  sessions: [] as SessionMeta[],
  sessionsLoaded: false,

  tabs: [] as { id: string; name: string; status: ConnStatus }[],
  activeId: "",
  activeTab: "",

  /** 每个标签各自的连接状态，切标签不会互相覆盖 */
  conns: {} as Record<
    string,
    { sessionId: string; banner: string; latency: number | null }
  >,

  /** 活动标签的连接镜像，供状态栏与文件面板读取 */
  conn: {
    status: "offline" as ConnStatus,
    sessionId: "",
    latency: null as number | null,
    encoding: "UTF-8",
    term: "xterm-256color",
    banner: "",
  },

  /** SFTP：只在连接成功后可用，状态全部来自 Rust 侧真实结果 */
  sftp: {
    status: "idle" as "idle" | "loading" | "ready" | "error",
    remotePath: "",
    entries: [] as RemoteEntry[],
    selected: [] as string[],
    error: "",
    loading: false,
    /** 上传时检测到同名文件，等待用户决定 */
    pendingUpload: null as null | { paths: string[]; conflicts: string[] },
  },

  /** 真实传输队列，初始为空 */
  transfers: [] as TransferTask[],

  ui: {
    newSessionOpen: false,
    editing: null as SessionMeta | null,
    settingsOpen: false,
    drawerOpen: true,
    /** 递增即请求侧栏聚焦搜索框 */
    searchFocusTick: 0,
    /** 终端配色：只有终端区跟着变，其余 UI 始终浅色 */
    termTheme: initialTermTheme(),
    /** 字体与字号 */
    termFont: readTermFont(),
    /** 连接成功后自动执行的命令（只影响当前会话） */
    loginScript: readLoginScript(),
    /** 执行完是否清屏，抹掉命令行本身的回显 */
    loginScriptClear: readLoginClear(),
    /** 待插入到活动终端的文本（由 SFTP 右键等触发，TerminalView 消费后清空） */
    termInsert: "",
    /** 递增即有一次新的插入请求，避免同一段文本被重复消费 */
    termInsertTick: 0,
  },
});

/** 把一段文本交给活动终端，粘贴到当前命令后面（不自动回车） */
export function insertToTerminal(text: string) {
  store.ui.termInsert = text;
  store.ui.termInsertTick++;
}

export type TermTheme = "dark" | "light";

/** 常见等宽字体；本机没装的会由浏览器回退到下一个 */
export const FONT_CHOICES = [
  "Cascadia Mono",
  "Cascadia Code",
  "JetBrains Mono",
  "Maple Mono",
  "Consolas",
  "Fira Code",
  "Sarasa Mono SC",
];

/**
 * 宝塔风格：方括号包住、主机名橙色（256 色 208）、只显示当前目录名，
 * 与 BT-Panel 终端里 `[root@VM-0-4-centos ~]#` 的观感一致；`\$` 让普通用户显示 $。
 */
export const BT_PS1_SCRIPT = [
  "export PS1='[\\[\\e[38;5;208m\\]\\u@\\h\\[\\e[0m\\] \\W]\\$ '",
  "alias ls='ls --color=auto'",
  "alias ll='ls -alF --color=auto'",
].join("\n");

export interface TermFont {
  family: string;
  size: number;
}

function readTermFont(): TermFont {
  try {
    const raw = localStorage.getItem("corelink.termFont");
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TermFont>;
      return {
        family: typeof parsed.family === "string" ? parsed.family : "Cascadia Mono",
        size: typeof parsed.size === "number" ? parsed.size : 13.5,
      };
    }
  } catch {
    // 解析失败用默认值
  }
  return { family: "Cascadia Mono", size: 13.5 };
}

export function setTermFont(next: Partial<TermFont>) {
  store.ui.termFont = { ...store.ui.termFont, ...next };
  try {
    localStorage.setItem("corelink.termFont", JSON.stringify(store.ui.termFont));
  } catch {
    // 忽略
  }
}

/**
 * 旧版「冒号风格」模板（`\u@\h:` + 绿色）已下线：命中这条特征就当作空脚本，
 * 让老用户回到服务器原生提示符，而不是继续背着一个我们不再提供的样式。
 */
const LEGACY_COLON_PS1 = "export PS1='\\[\\e[32m\\]\\u@\\h";

function readLoginScript(): string {
  try {
    const v = localStorage.getItem("corelink.loginScript") ?? "";
    if (v.trimStart().startsWith(LEGACY_COLON_PS1)) {
      localStorage.removeItem("corelink.loginScript");
      return "";
    }
    return v;
  } catch {
    return "";
  }
}

export function setLoginScript(text: string) {
  store.ui.loginScript = text;
  try {
    localStorage.setItem("corelink.loginScript", text);
  } catch {
    // 忽略
  }
}

/**
 * 把多行脚本压成一条可执行命令：
 * 逐行发送会让 shell 把每行都回显出来，屏幕上留一串命令；压成一行只回显一次，
 * 再配合「执行后清屏」就完全看不见。注释行必须剔除，否则 `; #` 会把后面的命令全注释掉。
 */
export function oneLineScript(script: string): string {
  return script
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .join("; ");
}

function readLoginClear(): boolean {
  try {
    return localStorage.getItem("corelink.loginScriptClear") !== "0";
  } catch {
    return true;
  }
}

/** 把一段命令立刻送进当前活动会话（改模板后立刻能看到效果，不必重连） */
export async function pushToActiveSession(text: string) {
  const id = store.conn.sessionId;
  if (!id || !text) return false;
  try {
    await invoke("pty_input", { id, data: text + "\n" });
    return true;
  } catch {
    return false;
  }
}

/** 服务器原生提示符（CentOS 默认样式），用于撤销自定义 PS1 */
export const DEFAULT_PS1_SCRIPT = "export PS1='[\\u@\\h \\W]\\$ '";

export function setLoginClear(on: boolean) {  store.ui.loginScriptClear = on;
  try {
    localStorage.setItem("corelink.loginScriptClear", on ? "1" : "0");
  } catch {
    // 忽略
  }
}

function initialTermTheme(): TermTheme {
  try {
    const v = localStorage.getItem("corelink.termTheme");
    if (v === "light" || v === "dark") return v;
  } catch {
    // 隐私模式或非浏览器环境
  }
  return "dark";
}

export function setTermTheme(mode: TermTheme) {
  store.ui.termTheme = mode;
  try {
    localStorage.setItem("corelink.termTheme", mode);
  } catch {
    // 忽略
  }
}

// ---------------------------------------------------------------- sessions

export async function loadSessions() {
  try {
    store.sessions = await invoke<SessionMeta[]>("sessions_list");
  } catch {
    store.sessions = [];
  } finally {
    store.sessionsLoaded = true;
  }
}

export async function upsertSession(meta: SessionMeta) {
  store.sessions = await invoke<SessionMeta[]>("session_upsert", { meta });
  store.ui.newSessionOpen = false;
  store.ui.editing = null;
}

export async function deleteSession(id: string) {
  const meta = store.sessions.find((s) => s.id === id);
  if (store.tabs.find((t) => t.id === id)) closeTab(id);
  store.sessions = await invoke<SessionMeta[]>("session_delete", { id });
  // 会话没了，凭据也要跟着清掉，避免留下无主密码
  if (meta) await deleteCredential(meta);
}

export function groupsOf(sessions: SessionMeta[]) {
  const map = new Map<string, SessionMeta[]>();
  for (const s of sessions) {
    const key = s.group || "未分组";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(s);
  }
  return [...map.entries()].map(([name, list]) => ({ name, sessions: list }));
}

// ---------------------------------------------------------------- tabs

export function openSession(s: SessionMeta) {
  if (!store.tabs.find((t) => t.id === s.id)) {
    store.tabs.push({ id: s.id, name: s.name, status: "offline" });
    store.conns[s.id] = { sessionId: "", banner: "", latency: null };
  }
  store.activeTab = s.id;
  store.activeId = s.id;
  syncActiveConn();
  syncSftp();
}

/** 把活动标签的连接状态镜像到 store.conn，并同步文件面板 */
export function syncActiveConn() {
  const tab = store.tabs.find((t) => t.id === store.activeTab);
  const c = store.activeTab ? store.conns[store.activeTab] : undefined;
  store.conn.sessionId = c?.sessionId ?? "";
  store.conn.banner = c?.banner ?? "";
  store.conn.status = tab?.status ?? "offline";
  store.conn.latency = c?.latency ?? null;
}

export function setTabStatus(id: string, status: ConnStatus) {
  const tab = store.tabs.find((t) => t.id === id);
  if (tab) tab.status = status;
  if (store.activeTab === id) store.conn.status = status;
}

export function setTabSession(id: string, sessionId: string, banner: string) {
  if (!store.conns[id]) store.conns[id] = { sessionId: "", banner: "", latency: null };
  store.conns[id].sessionId = sessionId;
  store.conns[id].banner = banner;
  setTabStatus(id, "online");
  if (store.activeTab === id) {
    store.conn.sessionId = sessionId;
    store.conn.banner = banner;
  }
}

export function clearTabSession(id: string) {
  if (store.conns[id]) {
    store.conns[id].sessionId = "";
    store.conns[id].banner = "";
  }
  setTabStatus(id, "offline");
  if (store.activeTab === id) {
    store.conn.sessionId = "";
    store.conn.banner = "";
    resetSftp();
  }
}

export function selectTab(id: string) {
  store.activeTab = id;
  store.activeId = id;
  syncActiveConn();
  syncSftp();
}

export function closeTab(id: string) {
  const i = store.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  // 关标签必须断连接，否则后台的 pty 与 sftp 通道会一直挂着
  const sid = store.conns[id]?.sessionId;
  if (sid) invoke("ssh_disconnect", { id: sid }).catch(() => {});
  delete store.conns[id];

  const wasActive = store.activeTab === id;
  store.tabs.splice(i, 1);
  if (wasActive) {
    const next = store.tabs[Math.min(i, store.tabs.length - 1)];
    store.activeTab = next?.id ?? "";
    store.activeId = store.activeTab;
    syncActiveConn();
    syncSftp();
  }
}

// ---------------------------------------------------------------- sftp

interface SftpStatus {
  ready: boolean;
  cwd: string;
  error: string | null;
}

export function resetSftp(status: "idle" | "error" = "idle", error = "") {
  store.sftp.status = status;
  store.sftp.error = error;
  store.sftp.remotePath = "";
  store.sftp.entries = [];
  store.sftp.selected = [];
}

/** 连接建立后调用：确认通道可用并把远端主目录读出来 */
export async function syncSftp() {
  const id = store.conn.sessionId;
  if (!id) {
    resetSftp();
    return;
  }
  store.sftp.status = "loading";
  store.sftp.error = "";
  try {
    const st = await invoke<SftpStatus>("sftp_status", { id });
    if (!st.ready) {
      resetSftp("error", st.error ?? "SFTP 通道不可用");
      return;
    }
    store.sftp.status = "ready";
    await listDir(st.cwd);
  } catch (e: any) {
    resetSftp("error", typeof e === "string" ? e : (e?.message ?? "SFTP 初始化失败"));
  }
}

export async function listDir(path: string) {
  const id = store.conn.sessionId;
  if (!id) return;
  store.sftp.loading = true;
  try {
    const entries = await invoke<RemoteEntry[]>("sftp_list", { id, path });
    store.sftp.entries = entries;
    store.sftp.remotePath = path;
    store.sftp.selected = [];
    store.sftp.status = "ready";
  } catch (e: any) {
    store.sftp.error = typeof e === "string" ? e : (e?.message ?? "读取目录失败");
  } finally {
    store.sftp.loading = false;
  }
}

export function refreshDir() {
  if (store.sftp.remotePath) return listDir(store.sftp.remotePath);
}

function joinRemote(dir: string, name: string) {
  const d = dir.replace(/\/+$/, "");
  return d ? `${d}/${name}` : `/${name}`;
}

export async function makeDir(name: string) {
  const id = store.conn.sessionId;
  if (!id || !name.trim()) return;
  await invoke("sftp_mkdir", { id, path: joinRemote(store.sftp.remotePath, name.trim()) });
  await refreshDir();
}

export async function renameEntry(from: string, to: string) {
  const id = store.conn.sessionId;
  if (!id || !to.trim()) return;
  const parent = from.slice(0, from.lastIndexOf("/"));
  await invoke("sftp_rename", { id, from, to: joinRemote(parent, to.trim()) });
  await refreshDir();
}

export async function removeEntry(e: RemoteEntry) {
  const id = store.conn.sessionId;
  if (!id) return;
  await invoke("sftp_remove", { id, path: e.path, dir: e.dir });
  await refreshDir();
}

export async function pickAndUpload() {
  const picked = await open({ multiple: true, title: "选择要上传的文件" });
  if (!picked) return;
  const paths = Array.isArray(picked) ? picked : [picked];
  await uploadPaths(paths);
}

/** 上传一批本地绝对路径（选择器与拖拽共用）：先探同名，再决定是否弹冲突确认 */
export async function uploadPaths(paths: string[]) {
  const id = store.conn.sessionId;
  if (!id || !paths.length) return;

  // 先探同名，避免 create() 直接截断覆盖
  let conflicts: string[] = [];
  try {
    conflicts = await invoke<string[]>("sftp_check_conflict", {
      id,
      localPaths: paths,
      remoteDir: store.sftp.remotePath,
    });
  } catch {
    conflicts = [];
  }

  if (conflicts.length) {
    store.sftp.pendingUpload = { paths, conflicts };
    return;
  }
  await invoke("sftp_upload", { id, localPaths: paths, remoteDir: store.sftp.remotePath });
}

/** 冲突弹窗的选择：覆盖同名，或跳过同名 */
export async function resolveUpload(mode: "overwrite" | "skip") {
  const pending = store.sftp.pendingUpload;
  const id = store.conn.sessionId;
  store.sftp.pendingUpload = null;
  if (!pending || !id) return;

  const paths =
    mode === "skip"
      ? pending.paths.filter((p) => {
          const name = p.split(/[\\/]/).filter(Boolean).pop() ?? p;
          return !pending.conflicts.includes(name);
        })
      : pending.paths;

  if (!paths.length) return;
  await invoke("sftp_upload", { id, localPaths: paths, remoteDir: store.sftp.remotePath });
}

export async function pickAndDownload(entries: RemoteEntry[]) {
  const id = store.conn.sessionId;
  if (!id || !entries.length) return;
  const dir = await open({ directory: true, title: "选择下载到的本地目录" });
  if (!dir) return;
  await invoke("sftp_download", {
    id,
    remotePaths: entries.map((e) => e.path),
    localDir: String(dir),
  });
}

export function cancelTransfer(tid: string) {
  invoke("transfer_cancel", { tid }).catch(() => {});
}

export function clearFinished() {
  store.transfers = store.transfers.filter((t) => t.status === "running");
}

interface ProgressEvent {
  tid: string;
  name: string;
  dir: "up" | "down";
  target: string;
  size: number;
  transferred: number;
  status: "running" | "done" | "failed";
  error: string | null;
}

const speedTrack = new Map<string, { t: number; bytes: number; speed: number }>();

export async function initTransferEvents() {
  try {
    await listen<ProgressEvent>("sftp:progress", (e) => {
    const p = e.payload;
    const now = performance.now();
    const prev = speedTrack.get(p.tid);
    let speed = prev?.speed ?? 0;
    if (prev) {
      const dt = (now - prev.t) / 1000;
      if (dt >= 0.2) {
        speed = Math.max(0, Math.round((p.transferred - prev.bytes) / dt));
        speedTrack.set(p.tid, { t: now, bytes: p.transferred, speed });
      }
    } else {
      speedTrack.set(p.tid, { t: now, bytes: p.transferred, speed: 0 });
    }

    const task: TransferTask = {
      id: p.tid,
      name: p.name,
      dir: p.dir,
      target: p.target,
      size: p.size,
      transferred: p.transferred,
      speed: p.status === "running" ? speed : 0,
      status: p.status,
      error: p.error ?? undefined,
    };

    const i = store.transfers.findIndex((t) => t.id === p.tid);
    if (i >= 0) store.transfers[i] = task;
    else store.transfers.unshift(task);

    if (p.status !== "running") {
      speedTrack.delete(p.tid);
      if (p.status === "done") refreshDir();
    }
  });
  } catch {
    // 纯浏览器预览下没有 Tauri 事件系统，忽略
  }
}

// ---------------------------------------------------------------- 凭据

/** 从系统凭据库取密码，没有就返回空串 */
export async function loadCredential(meta: SessionMeta): Promise<string> {
  try {
    const res = await invoke<{ password: string; found: boolean }>("cred_get", {
      host: meta.host,
      port: meta.port,
      user: meta.user,
    });
    return res.found ? res.password : "";
  } catch {
    return "";
  }
}

export async function saveCredential(meta: SessionMeta, password: string) {
  if (!password) return;
  await invoke("cred_save", {
    host: meta.host,
    port: meta.port,
    user: meta.user,
    password,
  });
}

export async function deleteCredential(meta: SessionMeta) {
  try {
    await invoke("cred_delete", { host: meta.host, port: meta.port, user: meta.user });
  } catch {
    // 本来就没有，忽略
  }
}

/** 设置面板用：清掉所有会话对应的凭据，并把「记住密码」开关复位 */
export async function clearAllCredentials() {
  const all = [...store.sessions];
  for (const s of all) {
    await deleteCredential(s);
    if (s.savePassword) {
      try {
        await upsertSession({ ...s, savePassword: false });
      } catch {
        // 会话已损坏也不阻断清理
      }
    }
  }
}

// ---------------------------------------------------------------- format

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function fmtSpeed(n: number): string {
  return `${fmtSize(n)}/s`;
}

/** unix 秒 → MM-DD HH:mm；0 表示未知 */
export function fmtTime(secs: number): string {
  if (!secs) return "—";
  const d = new Date(secs * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
