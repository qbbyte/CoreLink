import { invoke } from "@tauri-apps/api/core";

/** 远端系统识别结果 */
export interface OsInfo {
  /** 图标族：ubuntu | debian | redhat | arch | alpine | macos | bsd | linux | unknown */
  family: string;
  /** 原始 ID（`os-release` 的 `ID`），用于取品牌图标 */
  distro: string;
  /** 原样展示的系统名，例如 `Ubuntu 24.04.1 LTS` */
  name: string;
}

/**
 * 读一次远端的 `/etc/os-release` 与 `uname -s`。
 *
 * 需要一条已建立的会话；连不上或远端没有这两个命令时抛错，调用方直接忽略即可。
 */
export function osProbe(id: string): Promise<OsInfo> {
  return invoke<OsInfo>("os_probe", { id });
}
