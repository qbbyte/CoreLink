/**
 * 前后端共享的类型。
 *
 * 字段名以 Rust 侧 serde 实际输出为准：多数结构体带 `rename_all = "camelCase"`，
 * `ConnectResult` 没加，所以仍是 snake_case（`session_id`），不要"顺手"改名。
 */

export type ConnStatus = "offline" | "connecting" | "online" | "error";

export type TermTheme = "dark" | "light";

export type TransferDirection = "up" | "down";

export type TransferStatus = "running" | "done" | "failed";

export interface SessionMeta {
  id: string;
  name: string;
  group: string;
  host: string;
  port: number;
  user: string;
  /** 是否把密码存入系统凭据库 */
  savePassword?: boolean;
  /** 认证方式：password（默认）| key */
  authType?: "password" | "key";
  /** 私钥认证时的私钥文件路径 */
  keyPath?: string;
}

/** `ssh_connect` 的入参，对应 Rust 的 `ConnectOpts`（camelCase）。 */
export interface ConnectOptions {
  host: string;
  port: number;
  user: string;
  password: string;
  keyPath?: string | null;
  keyPassphrase?: string | null;
  acceptFingerprint?: string | null;
  cols?: number;
  rows?: number;
}

/** `ssh_connect` 的返回值，Rust 侧未做 rename，字段是 snake_case。 */
export interface ConnectResult {
  session_id: string;
  banner: string;
  fingerprint: string;
}

export interface RemoteEntry {
  name: string;
  path: string;
  dir: boolean;
  link: boolean;
  size: number;
  /** unix 秒，0 表示服务端未提供 */
  mtime: number;
  perm: string;
}

export interface SftpStatus {
  ready: boolean;
  cwd: string;
  error: string | null;
}

export interface TransferTask {
  id: string;
  name: string;
  dir: TransferDirection;
  target: string;
  size: number;
  transferred: number;
  /** 前端按时间差算出的瞬时速度，字节/秒 */
  speed: number;
  status: TransferStatus;
  error?: string;
}

/** `sftp:progress` 事件的 payload。 */
export interface TransferProgressEvent {
  tid: string;
  name: string;
  dir: TransferDirection;
  target: string;
  size: number;
  transferred: number;
  status: TransferStatus;
  error: string | null;
}

export interface CredentialResult {
  password: string;
  found: boolean;
}

export interface LocalFileInfo {
  path: string;
  name: string;
  size: number;
  dir: boolean;
  exists: boolean;
}

export interface TermFont {
  family: string;
  size: number;
}

/** 上传时发现同名文件，等用户决定覆盖还是跳过。 */
export interface PendingUpload {
  paths: string[];
  conflicts: string[];
}

/** 后端 `AppError` 序列化后的形状（见 src-tauri/src/error.rs）。 */
export interface ErrorPayload {
  kind: "other" | "notConnected" | "hostKeyUnknown" | "hostKeyMismatch" | string;
  message: string;
  host?: string;
  port?: number;
  fingerprint?: string;
  keyType?: string;
  storedFingerprint?: string;
}
