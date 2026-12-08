/** 端口占用：列出远端正在监听的端口。 */

import { invoke } from "@tauri-apps/api/core";

import type { PortList } from "../types";

/** 扫一次监听端口。只在端口面板可见时调用。 */
export const portList = (id: string) => invoke<PortList>("port_list", { id });
