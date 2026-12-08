/** 本地文件系统查询（拖拽上传时取真实文件名与大小）。 */

import { invoke } from "@tauri-apps/api/core";

import type { LocalFileInfo } from "../types";

export const localStat = (paths: string[]) =>
  invoke<LocalFileInfo[]>("local_stat", { paths });
