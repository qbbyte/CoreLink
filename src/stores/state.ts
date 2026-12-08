/**
 * 全局状态单例。
 *
 * 只放数据形状，不放行为：读写动作在 `ui.ts` / `session.ts` / `sftp.ts` /
 * `transfer.ts` / `credential.ts` 里，各自 `import { store } from "./state"`。
 * 这样依赖方向始终是「行为模块 → 状态模块」，不存在互相 import。
 */

import { reactive } from "vue";
import type {
  ConnStatus,
  FilePreviewState,
  ForwardRule,
  PortEntry,
  RemoteEntry,
  SessionMeta,
  SysStats,
  TermFont,
  TermTheme,
  TransferTask,
} from "../types";
import { readLoginClear, readLoginScript, readTermFont, readTermTheme } from "./persist";

export interface TabMeta {
  id: string;
  name: string;
  status: ConnStatus;
}

/** 单个标签的连接上下文，切标签时互不覆盖 */
export interface TabConn {
  sessionId: string;
  banner: string;
  latency: number | null;
}

export const store = reactive({
  /** 全部来自本地 sessions.json，无内置数据 */
  sessions: [] as SessionMeta[],
  sessionsLoaded: false,

  tabs: [] as TabMeta[],
  activeId: "",
  activeTab: "",

  /** 每个标签各自的连接状态，切标签不会互相覆盖 */
  conns: {} as Record<string, TabConn>,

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
    /** 正在预览的远端文件（已加载部分的累计状态），null 表示没打开 */
    preview: null as FilePreviewState | null,
    /** 预览读取中（大文件或慢链路时先给个加载态） */
    previewLoading: false,
  },

  /** 真实传输队列，初始为空 */
  transfers: [] as TransferTask[],

  /** 端口转发：只显示当前活动会话的规则，权威数据仍在 Rust 侧 */
  forwards: [] as ForwardRule[],
  /** 转发面板是否打开 */
  forwardOpen: false,

  /**
   * 资源监控。只在抽屉的资源页可见时轮询，`stats` 保留最后一次读数，
   * 因此面板关掉后状态栏还能显示上一次的 CPU / 内存占比。
   */
  sys: {
    stats: null as SysStats | null,
    error: "",
  },

  /** 端口占用。刷新节奏比资源慢，进面板拉一次、之后 10 秒一轮。 */
  ports: {
    entries: [] as PortEntry[],
    source: "",
    limited: false,
    error: "",
    loading: false,
  },

  ui: {
    newSessionOpen: false,
    editing: null as SessionMeta | null,
    settingsOpen: false,
    drawerOpen: true,
    /** 抽屉当前显示哪一页 */
    drawerTab: "transfer" as "transfer" | "sys" | "ports",
    /**
     * 窄窗下文件面板是否展开。宽窗时 SFTP 常驻第四列，这个值不起作用，
     * 由 CSS 媒体查询控制（<=1100px 才变成覆盖式浮层）。
     */
    sftpOpen: false,
    /** 递增即请求侧栏聚焦搜索框 */
    searchFocusTick: 0,
    /** 终端配色：只有终端区跟着变，其余 UI 始终浅色 */
    termTheme: readTermTheme() as TermTheme,
    /** 字体与字号 */
    termFont: readTermFont() as TermFont,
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
