/**
 * 命令广播：把当前终端的输入再发给其它已连接的会话。
 *
 * 只在用户显式打开开关时生效 —— 广播状态下敲一条 `rm` 会同时命中所有机器，
 * 所以开关刻意不持久化：重启一定是关着的。
 */

import { ptyInput } from "../api/ssh";
import { store } from "./state";

/** 除当前会话外，还有哪些会话能收到广播（去重，空会话跳过） */
export function broadcastTargets(excludeSessionId = ""): string[] {
  const ids: string[] = [];
  for (const c of Object.values(store.conns)) {
    if (!c.sessionId || c.sessionId === excludeSessionId) continue;
    if (!ids.includes(c.sessionId)) ids.push(c.sessionId);
  }
  return ids;
}

export function broadcastInput(fromSessionId: string, data: string) {
  for (const id of broadcastTargets(fromSessionId)) {
    ptyInput(id, data).catch(() => {});
  }
}

export function setBroadcast(on: boolean) {
  store.ui.broadcast = on;
}
