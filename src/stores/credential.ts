/**
 * 系统凭据库里的密码：读、写、删、整体清空。
 *
 * 密码本身由 Rust 侧交给 keyring，前端只传 host / port / user 三元组。
 */

import { credentialDelete, credentialGet, credentialSave } from "../api/credential";
import { sessionUpsert } from "../api/session";
import type { SessionMeta } from "../types";
import { store } from "./state";

/** 凭据的键只有三元组，跳板机也复用同一套 */
type CredKey = Pick<SessionMeta, "host" | "port" | "user">;

/** 从系统凭据库取密码，没有就返回空串 */
export async function loadCredential(meta: CredKey): Promise<string> {
  try {
    const res = await credentialGet(meta.host, meta.port, meta.user);
    return res.found ? res.password : "";
  } catch {
    return "";
  }
}

export async function saveCredential(meta: CredKey, password: string) {
  if (!password) return;
  await credentialSave(meta.host, meta.port, meta.user, password);
}

export async function deleteCredential(meta: CredKey) {
  try {
    await credentialDelete(meta.host, meta.port, meta.user);
  } catch {
    // 本来就没有，忽略
  }
}

/** 设置面板用：清掉所有会话对应的凭据，并把「记住密码」开关复位 */
export async function clearAllCredentials() {
  const all = [...store.sessions];
  for (const s of all) {
    await deleteCredential(s);
    if (s.savePassword) {
      try {
        store.sessions = await sessionUpsert({ ...s, savePassword: false });
      } catch {
        // 会话已损坏也不阻断清理
      }
    }
  }
}
