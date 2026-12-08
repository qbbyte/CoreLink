/** SFTP 目录操作与传输命令。 */

import { invoke } from "@tauri-apps/api/core";

import type { RemoteEntry, SftpStatus } from "../types";

export const sftpStatus = (id: string) => invoke<SftpStatus>("sftp_status", { id });

export const sftpList = (id: string, path: string) =>
  invoke<RemoteEntry[]>("sftp_list", { id, path });

export const sftpMkdir = (id: string, path: string) =>
  invoke<void>("sftp_mkdir", { id, path });

export const sftpRename = (id: string, from: string, to: string) =>
  invoke<void>("sftp_rename", { id, from, to });

export const sftpRemove = (id: string, path: string, dir: boolean) =>
  invoke<void>("sftp_remove", { id, path, dir });

/** 上传前探测同名文件，返回会被覆盖的文件名。 */
export const sftpCheckConflict = (
  id: string,
  localPaths: string[],
  remoteDir: string
) => invoke<string[]>("sftp_check_conflict", { id, localPaths, remoteDir });

export const sftpUpload = (
  id: string,
  localPaths: string[],
  remoteDir: string
) => invoke<string[]>("sftp_upload", { id, localPaths, remoteDir });

export const sftpDownload = (
  id: string,
  remotePaths: string[],
  localDir: string
) => invoke<string[]>("sftp_download", { id, remotePaths, localDir });

export const transferCancel = (tid: string) =>
  invoke<void>("transfer_cancel", { tid });
