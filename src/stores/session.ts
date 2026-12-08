/**
 * 会话列表与标签页。
 *
 * 标签是「打开着的会话」，连接状态按标签分别记录在 `store.conns`，
 * 再把活动标签镜像到 `store.conn` 给状态栏和文件面板用。
 */

import { sessionDelete, sessionList, sessionUpsert } from "../api/session";
import { sshDisconnect } from "../api/ssh";
import type { ConnStatus, SessionMeta } from "../types";
import { deleteCredential } from "./credential";
import { resetSftp, syncSftp } from "./sftp";
import { store } from "./state";
import { clearSysStats } from "./sysmon";

// ---------------------------------------------------------------- 列表

export async function loadSessions() {
  try {
    store.sessions = await sessionList();
  } catch {
    store.sessions = [];
  } finally {
    store.sessionsLoaded = true;
  }
}

export async function upsertSession(meta: SessionMeta) {
  store.sessions = await sessionUpsert(meta);
  store.ui.newSessionOpen = false;
  store.ui.editing = null;
}

export async function deleteSession(id: string) {
  const meta = store.sessions.find((s) => s.id === id);
  if (store.tabs.find((t) => t.id === id)) closeTab(id);
  store.sessions = await sessionDelete(id);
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

// ---------------------------------------------------------------- 标签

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
  // 换了一台机器，资源读数必须先清掉，不能拿旧值冒充新会话
  clearSysStats();
}

export function closeTab(id: string) {
  const i = store.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  // 关标签必须断连接，否则后台的 pty 与 sftp 通道会一直挂着
  const sid = store.conns[id]?.sessionId;
  if (sid) sshDisconnect(sid).catch(() => {});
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
