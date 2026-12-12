/**
 * 会话列表与标签页。
 *
 * 标签是「打开着的会话」，连接状态按标签分别记录在 `store.conns`，
 * 再把活动标签镜像到 `store.conn` 给状态栏和文件面板用。
 */

import { sessionDelete, sessionList, sessionUpsert } from "../api/session";
import { osProbe } from "../api/osprobe";
import { sshDisconnect } from "../api/ssh";
import type { ConnStatus, SessionMeta } from "../types";
import { deleteCredential } from "./credential";
import { pushLog } from "./eventlog";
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

/**
 * 把探测到的远端系统写回会话。
 *
 * 只在真的变了才落盘：每次连接都调一次，没必要为同一个值反复重写 `sessions.json`。
 * 不碰 `ui.newSessionOpen` / `ui.editing` —— 这条路径跟弹窗无关，不能顺手关掉别的东西。
 */
export async function rememberOs(
  meta: SessionMeta | undefined,
  os: { family: string; distro: string; name: string }
) {
  if (!meta) return;
  const fresh = store.sessions.find((s) => s.id === meta.id);
  if (!fresh) return;
  const name = os.name || fresh.osName || "";
  if (fresh.os === os.family && fresh.osDistro === os.distro && fresh.osName === name) return;
  try {
    store.sessions = await sessionUpsert({
      ...fresh,
      os: os.family,
      osDistro: os.distro,
      osName: name,
    });
  } catch {
    // 落盘失败只影响图标，不值得打断已经连上的会话
  }
}

/**
 * 探一次远端系统并写回会话。
 *
 * @param sessionId 已建立的会话 id（空串直接返回 false，调用方不用判断）
 * @param meta 会话元数据，用于定位 `sessions.json` 里那一条
 * @param quiet 失败时不写事件日志（自动重试用得到，避免刷屏）
 * @returns 是否成功
 */
export async function probeOs(
  sessionId: string,
  meta: SessionMeta | undefined,
  quiet = false
): Promise<boolean> {
  if (!sessionId) return false;
  try {
    const info = await osProbe(sessionId);
    await rememberOs(meta, info);
    return true;
  } catch (e) {
    if (!quiet) {
      const why = e instanceof Error ? e.message : String(e);
      pushLog("warn", "系统识别", `读不到远端系统信息：${why}`);
    }
    return false;
  }
}

export async function deleteSession(id: string) {
  const meta = store.sessions.find((s) => s.id === id);
  if (store.tabs.find((t) => t.id === id)) closeTab(id);
  store.sessions = await sessionDelete(id);
  // 会话没了，凭据也要跟着清掉，避免留下无主密码
  if (meta) await deleteCredential(meta);
}

// 分组不走这里：分组树由 src/utils/groups.ts 从会话列表现算（路径 `/` 分层）

/**
 * 批量应用分组改动（拖拽 / 改名 / 解散目录都走这一条）。
 *
 * 后端只有单条 upsert，所以逐条写；一次拖拽通常几台机器，几十毫秒的事。
 * 中途失败就停下并记日志——已经写进去的保持写入，不做回滚：
 * 回滚要再写一遍文件，失败时反而把成功的那部分也弄丢。
 */
export async function regroupSessions(patch: { id: string; group: string }[]) {
  let changed = 0;
  for (const p of patch) {
    const meta = store.sessions.find((s) => s.id === p.id);
    if (!meta || (meta.group ?? "") === p.group) continue;
    try {
      store.sessions = await sessionUpsert({ ...meta, group: p.group });
      changed += 1;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      pushLog("warn", "分组", `保存分组失败（写入 ${changed} 条后停下）：${why}`);
      return changed;
    }
  }
  return changed;
}

// ---------------------------------------------------------------- 标签

export function openSession(s: SessionMeta) {
  if (!store.tabs.find((t) => t.id === s.id)) {
    store.tabs.push({ id: s.id, name: s.name, status: "offline" });
    store.conns[s.id] = { sessionId: "", banner: "", latency: null };
  }
  store.activeTab = s.id;
  store.activeId = s.id;
  // 从主机库点进来就切回终端视图，否则打开的标签还在后台看不见
  store.ui.workView = "terminal";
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
  pushLog("info", "连接", `${sessionName(id)} 已连接${banner ? ` · ${banner}` : ""}`);
}

export function clearTabSession(id: string) {
  const wasOnline = !!store.conns[id]?.sessionId;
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
  // 只记真正断掉的，避免未连上就关标签也刷一行
  if (wasOnline) pushLog("info", "连接", `${sessionName(id)} 已断开`);
}

function sessionName(tabId: string) {
  return store.tabs.find((t) => t.id === tabId)?.name ?? "会话";
}

export function selectTab(id: string) {
  store.activeTab = id;
  store.activeId = id;
  syncActiveConn();
  syncSftp();
  // 换了一台机器，资源读数必须先清掉，不能拿旧值冒充新会话
  clearSysStats();
}

/**
 * 按当前顺序前后切标签，到头绕回去。
 *
 * 切标签意味着要看终端，所以顺手把工作区切回终端视图 —— 否则在主机库里
 * 按 Ctrl+Tab，标签换了却还停在主机库，看着像没反应。
 */
export function cycleTab(step: number) {
  const tabs = store.tabs;
  if (!tabs.length) return;
  const i = tabs.findIndex((t) => t.id === store.activeTab);
  const next = tabs[(Math.max(i, 0) + step + tabs.length) % tabs.length];
  store.ui.workView = "terminal";
  selectTab(next.id);
}

/** 直达第 N 个标签（0 基）；超出范围什么都不做，不循环 */
export function jumpTab(index: number) {
  const t = store.tabs[index];
  if (!t) return;
  store.ui.workView = "terminal";
  selectTab(t.id);
}

/** 拖动标签换位置：只改显示顺序，连接与状态都挂在 id 上，不受影响 */
export function moveTab(from: number, to: number) {
  const tabs = store.tabs;
  if (from === to || from < 0 || to < 0 || from >= tabs.length || to >= tabs.length) return;
  const [moved] = tabs.splice(from, 1);
  tabs.splice(to, 0, moved);
}

// ---------------------------------------------------------------- 分屏

/** 分屏第二块终端的连接键：不占 `tabs`，但能单独记自己的连接状态 */
export function splitPaneId(tabId: string) {
  return `${tabId}#split`;
}

export function splitOf(tabId: string): "row" | "col" | undefined {
  return store.splits[tabId];
}

/** 点同一个方向两次收起分屏，点另一个方向则换方向 */
export function toggleSplit(tabId: string, dir: "row" | "col") {
  const cur = store.splits[tabId];
  if (cur === dir) {
    delete store.splits[tabId];
    return;
  }
  // 从"没有分屏"变出来时清掉旧的连接状态；换方向则保留那块正在跑的连接
  if (!cur) delete store.conns[splitPaneId(tabId)];
  store.splits[tabId] = dir;
}

export function closeSplit(tabId: string) {
  if (!store.splits[tabId]) return;
  delete store.splits[tabId];
  delete store.conns[splitPaneId(tabId)];
}

export function closeTab(id: string) {
  const i = store.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  // 分屏的第二块随标签一起消失，它的 TerminalView 卸载时会自己断开连接
  closeSplit(id);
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
