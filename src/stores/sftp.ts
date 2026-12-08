/**
 * 远端目录浏览与上传下载发起。
 *
 * 所有目录内容都来自 Rust 侧的 sftp_list 结果，前端不缓存、不推测。
 * 传输进度不在这里：它由事件驱动，见 `transfer.ts`。
 */

import { open } from "@tauri-apps/plugin-dialog";
import {
  sftpCheckConflict,
  sftpDownload,
  sftpList,
  sftpMkdir,
  sftpRemove,
  sftpRename,
  sftpStatus,
  sftpUpload,
} from "../api/sftp";
import type { RemoteEntry } from "../types";
import { errText } from "../utils/error";
import { store } from "./state";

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
    const st = await sftpStatus(id);
    if (!st.ready) {
      resetSftp("error", st.error ?? "SFTP 通道不可用");
      return;
    }
    store.sftp.status = "ready";
    await listDir(st.cwd);
  } catch (e) {
    resetSftp("error", errText(e, "SFTP 初始化失败"));
  }
}

export async function listDir(path: string) {
  const id = store.conn.sessionId;
  if (!id) return;
  store.sftp.loading = true;
  try {
    const entries = await sftpList(id, path);
    store.sftp.entries = entries;
    store.sftp.remotePath = path;
    store.sftp.selected = [];
    store.sftp.status = "ready";
  } catch (e) {
    store.sftp.error = errText(e, "读取目录失败");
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
  await sftpMkdir(id, joinRemote(store.sftp.remotePath, name.trim()));
  await refreshDir();
}

export async function renameEntry(from: string, to: string) {
  const id = store.conn.sessionId;
  if (!id || !to.trim()) return;
  const parent = from.slice(0, from.lastIndexOf("/"));
  await sftpRename(id, from, joinRemote(parent, to.trim()));
  await refreshDir();
}

export async function removeEntry(e: RemoteEntry) {
  const id = store.conn.sessionId;
  if (!id) return;
  await sftpRemove(id, e.path, e.dir);
  await refreshDir();
}

// ---------------------------------------------------------------- 上传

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
    conflicts = await sftpCheckConflict(id, paths, store.sftp.remotePath);
  } catch {
    conflicts = [];
  }

  if (conflicts.length) {
    store.sftp.pendingUpload = { paths, conflicts };
    return;
  }
  await sftpUpload(id, paths, store.sftp.remotePath);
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
  await sftpUpload(id, paths, store.sftp.remotePath);
}

// ---------------------------------------------------------------- 下载

export async function pickAndDownload(entries: RemoteEntry[]) {
  const id = store.conn.sessionId;
  if (!id || !entries.length) return;
  const dir = await open({ directory: true, title: "选择下载到的本地目录" });
  if (!dir) return;
  await sftpDownload(id, entries.map((e) => e.path), String(dir));
}
