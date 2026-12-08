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
  sftpReadText,
  sftpRemove,
  sftpRename,
  sftpStatus,
  sftpUpload,
} from "../api/sftp";
import type { RemoteEntry } from "../types";
import { b64ToBytes, makeDecoder } from "../utils/bytes";
import { errText } from "../utils/error";
import { store } from "./state";

export function resetSftp(status: "idle" | "error" = "idle", error = "") {
  store.sftp.status = status;
  store.sftp.error = error;
  store.sftp.remotePath = "";
  store.sftp.entries = [];
  store.sftp.selected = [];
  store.sftp.preview = null;
  store.sftp.previewLoading = false;
  // 会话没了，转发列表与面板一起收掉（Rust 侧已在 disconnect 里停掉监听）
  store.forwards = [];
  store.forwardOpen = false;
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

// ---------------------------------------------------------------- 预览

/** 预览请求序号：关闭弹层或改看别的文件后，迟到的响应直接丢弃 */
let previewSeq = 0;
/**
 * 预览用的流式解码器：首块按后端探测出的编码建好，之后每块复用。
 * 跨块被截断的 GBK 双字节 / UTF-8 三字节由它自己缓冲，不必后端对齐边界。
 */
let previewDecoder: TextDecoder | null = null;

/** 打开文本预览：先取第一块，其余按需继续加载。二进制判定与编码探测由 Rust 侧决定。 */
export async function openPreview(e: RemoteEntry) {
  const id = store.conn.sessionId;
  if (!id || e.dir) return;
  const seq = ++previewSeq;
  store.sftp.previewLoading = true;
  store.sftp.error = "";
  try {
    const chunk = await sftpReadText(id, e.path, 0);
    if (seq !== previewSeq) return;
    const decoder = chunk.binary ? null : makeDecoder(chunk.encoding);
    previewDecoder = decoder;
    store.sftp.preview = {
      path: chunk.path,
      name: chunk.name,
      size: chunk.size,
      next: chunk.next,
      eof: chunk.eof,
      binary: chunk.binary,
      encoding: chunk.encoding,
      text: decoder ? decoder.decode(b64ToBytes(chunk.bytes), { stream: true }) : "",
      loaded: chunk.read,
      loadingMore: false,
    };
  } catch (err) {
    if (seq === previewSeq) store.sftp.error = errText(err, "读取文件失败");
  } finally {
    if (seq === previewSeq) store.sftp.previewLoading = false;
  }
}

/** 取下一块并追加。滚动到底部与「继续加载」按钮共用。 */
export async function loadMorePreview() {
  const pv = store.sftp.preview;
  const id = store.conn.sessionId;
  if (!pv || !id || pv.eof || pv.binary || pv.loadingMore) return;

  const seq = previewSeq;
  pv.loadingMore = true;
  try {
    // 把首块判定的编码带回去，保证整份文件用同一套解码
    const chunk = await sftpReadText(id, pv.path, pv.next, pv.encoding);
    if (seq !== previewSeq) return;
    const decoder = previewDecoder ?? makeDecoder(pv.encoding);
    previewDecoder = decoder;
    pv.text += decoder.decode(b64ToBytes(chunk.bytes), { stream: true });
    pv.next = chunk.next;
    pv.loaded += chunk.read;
    pv.eof = chunk.eof;
    // 读完再把解码器里缓冲的半个字符冲出来
    if (chunk.eof) pv.text += decoder.decode();
    if (chunk.size > 0) pv.size = chunk.size;
  } catch (err) {
    if (seq === previewSeq) store.sftp.error = errText(err, "继续读取失败");
  } finally {
    if (seq === previewSeq) pv.loadingMore = false;
  }
}

export function closePreview() {
  previewSeq += 1;
  previewDecoder = null;
  store.sftp.preview = null;
  store.sftp.previewLoading = false;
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

/** 整目录上传。系统对话框不支持文件和目录混选，所以单独一个入口。 */
export async function pickAndUploadDir() {
  const picked = await open({ directory: true, title: "选择要上传的文件夹" });
  if (!picked) return;
  await uploadPaths([String(picked)]);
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
  await pickAndDownloadPaths(entries.map((e) => e.path));
}

/** 只要路径就能下：预览弹层手里只有 path，没有完整的 RemoteEntry */
export async function pickAndDownloadPaths(paths: string[]) {
  const id = store.conn.sessionId;
  if (!id || !paths.length) return;
  const dir = await open({ directory: true, title: "选择下载到的本地目录" });
  if (!dir) return;
  await sftpDownload(id, paths, String(dir));
}
