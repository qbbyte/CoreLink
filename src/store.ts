import { reactive } from "vue";
import { invoke } from "@tauri-apps/api/core";

export type ConnStatus = "offline" | "connecting" | "online" | "error";

export interface SessionMeta {
  id: string;
  name: string;
  group: string;
  host: string;
  port: number;
  user: string;
}

export interface TransferTask {
  id: string;
  name: string;
  dir: "up" | "down";
  target: string;
  size: number;
  transferred: number;
  speed: number;
  status: "queued" | "running" | "paused" | "failed" | "done";
}

export interface RemoteEntry {
  name: string;
  dir: boolean;
  size: number;
  mtime: string;
  perm: string;
}

export const store = reactive({
  /** 全部来自本地 sessions.json，无内置数据 */
  sessions: [] as SessionMeta[],
  sessionsLoaded: false,

  tabs: [] as { id: string; name: string; status: ConnStatus }[],
  activeId: "",
  activeTab: "",

  conn: {
    status: "offline" as ConnStatus,
    sessionId: "",
    latency: null as number | null,
    encoding: "UTF-8",
    term: "xterm-256color",
    banner: "",
  },

  /** SFTP 通道尚未接入，这里永远反映真实状态 */
  sftp: {
    connected: false,
    remotePath: "",
    entries: [] as RemoteEntry[],
  },

  /** 真实传输队列，初始为空 */
  transfers: [] as TransferTask[],

  ui: {
    newSessionOpen: false,
    editing: null as SessionMeta | null,
  },
});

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
  store.sessions = await invoke<SessionMeta[]>("session_delete", { id });
  const i = store.tabs.findIndex((t) => t.id === id);
  if (i >= 0) store.tabs.splice(i, 1);
  if (store.activeId === id) {
    store.activeId = "";
    store.activeTab = "";
  }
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
  }
  store.activeTab = s.id;
  store.activeId = s.id;
}

export function selectTab(id: string) {
  store.activeTab = id;
  store.activeId = id;
}

export function closeTab(id: string) {
  const i = store.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  store.tabs.splice(i, 1);
  if (store.activeTab === id) {
    store.activeTab = store.tabs[Math.max(0, i - 1)]?.id ?? "";
    store.activeId = store.activeTab;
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
