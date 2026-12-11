/**
 * 会话包：把「主机 + 分组 + 可选密码」装进一个加密文件，方便换机器或分给同事。
 *
 * 为什么加密放在前端做：WebCrypto 在 WebView2 / WKWebView 里都是原生实现，
 * 不用为一次导出引进 aes-gcm + pbkdf2 两个 crate；文件读写还是走 Rust 的
 * `local_write_text` / `local_read_text`，路径由系统对话框给。
 *
 * 格式（JSON，方便别人用脚本检查头部而不解密）：
 *
 * ```json
 * {
 *   "format": "coreterm.bundle",
 *   "version": 1,
 *   "cipher": "AES-GCM",
 *   "kdf": { "alg": "PBKDF2-SHA256", "iter": 210000, "salt": "<base64>" },
 *   "iv": "<base64>",
 *   "data": "<base64 密文，内含 payload 的 UTF-8 JSON>"
 * }
 * ```
 */

import type { SessionMeta } from "../types";

export const BUNDLE_FORMAT = "coreterm.bundle";
export const BUNDLE_VERSION = 1;
/** 21 万轮：笔记本上约 100–200ms，够挡住离线爆破又不至于让用户等 */
export const KDF_ITERATIONS = 210_000;

export interface BundleCredential {
  host: string;
  port: number;
  user: string;
  password: string;
}

export interface BundlePayload {
  app: "CoreTerm";
  exportedAt: string;
  sessions: SessionMeta[];
  /** 只有用户勾了「连密码一起导出」才有 */
  credentials?: BundleCredential[];
}

interface Envelope {
  format: string;
  version: number;
  cipher: "AES-GCM";
  kdf: { alg: "PBKDF2-SHA256"; iter: number; salt: string };
  iv: string;
  data: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function toBase64(bytes: Uint8Array): string {
  let bin = "";
  // 分块：fromCharCode 一次塞几万个参数会爆栈，8 KB 一档足够快
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  // 显式建在 ArrayBuffer 上：WebCrypto 收的是 BufferSource<ArrayBuffer>，
  // `Uint8Array<ArrayBufferLike>`（可能指向 SharedArrayBuffer）在 TS 里对不上
  const buf = new ArrayBuffer(bin.length);
  const out = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}

/** WebCrypto 的参数类型比 `Uint8Array` 更窄，这里统一收口，别在每个调用点散着 as */
const buf = (bytes: Uint8Array): BufferSource => bytes as unknown as BufferSource;

async function deriveKey(passphrase: string, salt: Uint8Array, iter: number) {
  const base = await crypto.subtle.importKey(
    "raw",
    textEncoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: buf(salt), iterations: iter, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

/**
 * 抹掉不该进包里的东西。
 *
 * `sessions.json` 里的密码本来就被 Rust 侧清空，但内存里的对象可能带着
 * 上一次连接填进去的 `password` / `keyPassphrase`；导出前统一剥掉，
 * 免得"顺手导出"把明文口令写进一个自以为是安全的文件。
 */
export function sanitizeSessions(sessions: SessionMeta[]): SessionMeta[] {
  return sessions.map((s) => {
    const copy: SessionMeta = { ...s };
    if (copy.proxy?.kind === "jump") {
      const proxy = { ...copy.proxy };
      delete proxy.password;
      delete proxy.keyPassphrase;
      copy.proxy = proxy;
    } else if (copy.proxy?.kind === "chain") {
      copy.proxy = {
        kind: "chain",
        hops: copy.proxy.hops.map((h) => {
          const hop = { ...h };
          delete hop.password;
          delete hop.keyPassphrase;
          return hop;
        }),
      };
    }
    return copy;
  });
}

export function buildPayload(
  sessions: SessionMeta[],
  credentials: BundleCredential[] = []
): BundlePayload {
  return {
    app: "CoreTerm",
    exportedAt: new Date().toISOString(),
    sessions: sanitizeSessions(sessions),
    ...(credentials.length ? { credentials } : {}),
  };
}

/** 加密封装。返回可直接写盘的 JSON 文本。 */
export async function encryptBundle(payload: BundlePayload, passphrase: string): Promise<string> {
  if (!passphrase.trim()) throw new Error("口令不能为空");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt, KDF_ITERATIONS);
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: buf(iv) },
    key,
    textEncoder.encode(JSON.stringify(payload))
  );
  const envelope: Envelope = {
    format: BUNDLE_FORMAT,
    version: BUNDLE_VERSION,
    cipher: "AES-GCM",
    kdf: { alg: "PBKDF2-SHA256", iter: KDF_ITERATIONS, salt: toBase64(salt) },
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(sealed)),
  };
  return JSON.stringify(envelope, null, 2);
}

/** 只读头部，用于「这个文件是不是会话包」的快速校验，不解密 */
export function peekBundle(text: string): { version: number; iter: number; exportedHint?: string } {
  const env = parseEnvelope(text);
  return { version: env.version, iter: env.kdf.iter };
}

function parseEnvelope(text: string): Envelope {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("这不是一个会话包（不是合法 JSON）");
  }
  const env = raw as Partial<Envelope>;
  if (env.format !== BUNDLE_FORMAT) throw new Error("这不是 CoreTerm 的会话包");
  if (env.version !== BUNDLE_VERSION) {
    throw new Error(`会话包版本 ${String(env.version)} 太新，先升级 CoreTerm`);
  }
  if (env.cipher !== "AES-GCM" || !env.kdf?.salt || !env.iv || !env.data) {
    throw new Error("会话包缺少加密参数，文件可能被改过");
  }
  return env as Envelope;
}

/** 解密并做形状校验。口令错会抛「口令不对」，与「文件坏了」区分开。 */
export async function decryptBundle(text: string, passphrase: string): Promise<BundlePayload> {
  const env = parseEnvelope(text);
  if (!passphrase) throw new Error("请输入口令");
  let plain: ArrayBuffer;
  try {
    const key = await deriveKey(passphrase, fromBase64(env.kdf.salt), env.kdf.iter);
    plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: buf(fromBase64(env.iv)) },
      key,
      buf(fromBase64(env.data))
    );
  } catch {
    // GCM 校验失败只有两种可能：口令错，或者密文被改过。对用户是同一件事
    throw new Error("口令不对，或文件已损坏");
  }
  let payload: unknown;
  try {
    payload = JSON.parse(textDecoder.decode(plain));
  } catch {
    throw new Error("解密成功但内容不是 JSON，会话包可能被外部工具重写过");
  }
  const p = payload as Partial<BundlePayload>;
  if (!Array.isArray(p.sessions)) throw new Error("会话包里没有会话列表");
  return {
    app: "CoreTerm",
    exportedAt: typeof p.exportedAt === "string" ? p.exportedAt : "",
    sessions: p.sessions as SessionMeta[],
    credentials: Array.isArray(p.credentials) ? (p.credentials as BundleCredential[]) : undefined,
  };
}

export interface MergeResult {
  /** 需要新建的会话（已重新分配 id，避免与现有记录撞车） */
  fresh: SessionMeta[];
  /** 已存在、跳过的数量 */
  skipped: number;
}

/**
 * 合并：同一台机器按 `user@host:port` 判定。
 *
 * 已存在的直接跳过而不是覆盖 —— 导入别人的包时，本机上的会话可能已经改过名、
 * 挪过分组、连过几百次，被一份"外来的默认值"盖掉是纯损失。
 */
export function mergeSessions(
  existing: SessionMeta[],
  incoming: SessionMeta[],
  makeId: () => string
): MergeResult {
  const seen = new Set(existing.map((s) => `${s.user}@${s.host}:${s.port}`));
  const fresh: SessionMeta[] = [];
  let skipped = 0;
  for (const s of incoming) {
    if (!s?.host || !s?.name) {
      skipped += 1;
      continue;
    }
    const key = `${s.user ?? "root"}@${s.host}:${s.port ?? 22}`;
    if (seen.has(key)) {
      skipped += 1;
      continue;
    }
    seen.add(key);
    fresh.push({ ...s, id: makeId(), port: Number(s.port) || 22, user: s.user || "root" });
  }
  return { fresh, skipped };
}
