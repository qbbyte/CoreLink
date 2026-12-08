/**
 * 命令层封装：页面与 store 不再直接写 `invoke("xxx", ...)` 字符串。
 *
 * 好处是命令名只有一处出现，参数名与 Rust 侧签名对齐，改后端时编译期就能发现。
 */

import { invoke } from "@tauri-apps/api/core";

import type { ConnectOptions, ConnectResult } from "../types";

export const sshConnect = (opts: ConnectOptions) =>
  invoke<ConnectResult>("ssh_connect", { opts });

export const ptyInput = (id: string, data: string) =>
  invoke<void>("pty_input", { id, data });

export const ptyResize = (id: string, cols: number, rows: number) =>
  invoke<void>("pty_resize", { id, cols, rows });

export const sshDisconnect = (id: string) =>
  invoke<void>("ssh_disconnect", { id });

/** known_hosts 文件路径，设置面板展示用。 */
export const knownHostsPath = () => invoke<string>("known_hosts_path");

/** 移除某主机的旧指纹，用于指纹变更后重新信任。 */
export const forgetHost = (host: string, port: number) =>
  invoke<void>("forget_host", { host, port });
