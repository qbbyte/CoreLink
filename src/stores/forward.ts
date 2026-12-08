/**
 * 端口转发：开启、关闭、拉取。
 *
 * 权威状态在 Rust 侧（监听端口也在那边），这里只做镜像：
 * 每次操作后整体重拉一次，前端不自己猜列表该怎么变。
 */

import { forwardList, forwardStart, forwardStop } from "../api/forward";
import type { ForwardRule } from "../types";
import { store } from "./state";

/** 拉取当前连接会话的转发列表；没连上就清空。 */
export async function refreshForwards() {
  const id = store.conn.sessionId;
  if (!id) {
    store.forwards = [];
    return;
  }
  try {
    store.forwards = await forwardList(id);
  } catch {
    // 连接刚断掉时拉取会失败，保持空列表比弹错误更合适
    store.forwards = [];
  }
}

export async function startForward(rule: Omit<ForwardRule, "id">) {
  const id = store.conn.sessionId;
  if (!id) throw new Error("尚未连接，无法开启转发");
  const created = await forwardStart(id, { ...rule, id: "" });
  await refreshForwards();
  return created;
}

export async function stopForward(forwardId: string) {
  await forwardStop(forwardId);
  await refreshForwards();
}

export function resetForwards() {
  store.forwards = [];
  store.forwardOpen = false;
}

/** 面板上的展示文案：`8080 → db:3306` / `1080 → SOCKS5` */
export function forwardLabel(rule: ForwardRule) {
  const local = `${rule.bindHost}:${rule.bindPort}`;
  return rule.kind === "local"
    ? `${local} → ${rule.destHost}:${rule.destPort}`
    : `${local} → SOCKS5`;
}
