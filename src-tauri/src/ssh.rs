mod known_hosts;
pub mod sftp;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use russh::client;
use russh::keys::{load_secret_key, HashAlg, PrivateKeyWithHashAlg, PublicKey};
use russh::ChannelMsg;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter};
use tokio::sync::mpsc;

use crate::config::{
    CONNECT_TIMEOUT, DEFAULT_PTY_COLS, DEFAULT_PTY_ROWS, KEEPALIVE_INTERVAL,
    KEEPALIVE_MAX_MISSED, PTY_COLS_RANGE, PTY_ROWS_RANGE, TERM_TYPE,
};
use crate::events::{self, PtyData, PtyExit};

// ---------------------------------------------------------------- 主机密钥校验

#[derive(Clone, Copy, PartialEq, Eq)]
enum KeyState {
    Trusted,
    TrustedNew,
    Unknown,
    Mismatch,
}

#[derive(Clone)]
struct KeyOutcome {
    state: KeyState,
    fingerprint: String,
    openssh: String,
    stored_fingerprint: String,
}

/// TOFU 校验器：已知且一致 → 放行；已知但不一致 → 阻断；未知 → 阻断并回传指纹，等用户确认。
pub struct ClientHandler {
    hostkey: String,
    known_path: PathBuf,
    accept_fingerprint: Option<String>,
    outcome: Arc<Mutex<Option<KeyOutcome>>>,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(&mut self, key: &PublicKey) -> Result<bool, Self::Error> {
        let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();
        let openssh = match key.to_openssh() {
            Ok(s) => s,
            Err(_) => return Ok(false),
        };

        let stored = known_hosts::lookup(&self.known_path, &self.hostkey);

        let (allowed, state, stored_fp) = match stored {
            Some(old) => {
                if old.trim() == openssh.trim() {
                    (true, KeyState::Trusted, String::new())
                } else {
                    let fp = PublicKey::from_openssh(old.trim())
                        .map(|k| k.fingerprint(HashAlg::Sha256).to_string())
                        .unwrap_or_else(|_| "无法解析".to_string());
                    (false, KeyState::Mismatch, fp)
                }
            }
            None => {
                let accepted = self
                    .accept_fingerprint
                    .as_deref()
                    .map(|fp| fp == fingerprint)
                    .unwrap_or(false);
                if accepted {
                    let _ = known_hosts::append(&self.known_path, &self.hostkey, &openssh);
                    (true, KeyState::TrustedNew, String::new())
                } else {
                    (false, KeyState::Unknown, String::new())
                }
            }
        };

        if let Ok(mut guard) = self.outcome.lock() {
            *guard = Some(KeyOutcome {
                state,
                fingerprint,
                openssh,
                stored_fingerprint: stored_fp,
            });
        }

        Ok(allowed)
    }
}

// ---------------------------------------------------------------- 数据模型

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectOpts {
    pub host: String,
    pub port: u16,
    pub user: String,
    /// 密码认证时是登录密码；私钥认证时忽略
    #[serde(default)]
    pub password: String,
    /// 私钥认证：私钥文件绝对路径（为空则走密码认证）
    #[serde(default)]
    pub key_path: Option<String>,
    /// 私钥口令（加密私钥才需要）
    #[serde(default)]
    pub key_passphrase: Option<String>,
    /// 用户已确认过的主机指纹；第二次连接时回传，用于把公钥写入 known_hosts。
    #[serde(default)]
    pub accept_fingerprint: Option<String>,
    /// 首次申请 PTY 时的终端列数；由前端按容器实际尺寸算出，缺省回退 120
    #[serde(default = "default_cols")]
    pub cols: u32,
    /// 首次申请 PTY 时的终端行数；缺省回退 32
    #[serde(default = "default_rows")]
    pub rows: u32,
}

fn default_cols() -> u32 {
    DEFAULT_PTY_COLS
}

fn default_rows() -> u32 {
    DEFAULT_PTY_ROWS
}

#[derive(Serialize)]
pub struct ConnectResult {
    pub session_id: String,
    pub banner: String,
    pub fingerprint: String,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ConnectError {
    HostKeyUnknown {
        host: String,
        port: u16,
        fingerprint: String,
        #[serde(rename = "keyType")]
        key_type: String,
    },
    HostKeyMismatch {
        host: String,
        port: u16,
        fingerprint: String,
        #[serde(rename = "storedFingerprint")]
        stored_fingerprint: String,
    },
    Other {
        message: String,
    },
}

impl ConnectError {
    fn other(msg: impl Into<String>) -> Self {
        ConnectError::Other {
            message: msg.into(),
        }
    }
}

/// PTY 事件循环的输入指令。
pub(crate) enum Cmd {
    Data(Vec<u8>),
    Resize(u32, u32),
    Close,
}

pub struct SshState {
    /// 一条 SSH 连接上挂多个通道：pty-shell 给终端、sftp subsystem 给文件面板
    pub(crate) sessions: Mutex<HashMap<String, SessionEntry>>,
    /// 已打开的 SFTP 通道（或失败原因），key 与会话 id 一致
    pub(crate) sftp: Mutex<HashMap<String, sftp::Slot>>,
    known_path: PathBuf,
}

pub(crate) struct SessionEntry {
    tx: mpsc::Sender<Cmd>,
}

impl Default for SshState {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            sftp: Mutex::new(HashMap::new()),
            known_path: known_hosts::default_path(),
        }
    }
}

impl SshState {
    pub(crate) fn sender(&self, id: &str) -> Option<mpsc::Sender<Cmd>> {
        self.sessions.lock().ok()?.get(id).map(|e| e.tx.clone())
    }

    /// 写入 known_hosts 的路径，供设置面板展示
    pub(crate) fn known_path(&self) -> &PathBuf {
        &self.known_path
    }

    pub(crate) fn slot_of(&self, id: &str) -> Option<sftp::Slot> {
        self.sftp.lock().ok()?.get(id).cloned()
    }

    pub(crate) fn set_slot(&self, id: &str, slot: sftp::Slot) {
        if let Ok(mut map) = self.sftp.lock() {
            map.insert(id.to_string(), slot);
        }
    }

    pub(crate) fn drop_sftp(&self, id: &str) {
        if let Ok(mut map) = self.sftp.lock() {
            map.remove(id);
        }
    }
}

// ---------------------------------------------------------------- 命令

/// 建立连接并启动 PTY 事件循环。
///
/// 只做业务：参数解包、错误映射、事件转发都在 `commands::ssh` 里完成。
pub(crate) async fn connect(
    app: &AppHandle,
    state: &SshState,
    opts: ConnectOpts,
) -> Result<ConnectResult, ConnectError> {
    if opts.host.trim().is_empty() {
        return Err(ConnectError::other("主机地址不能为空"));
    }

    let hostkey = known_hosts::host_key(&opts.host, opts.port);
    let known_path = state.known_path.clone();
    let outcome: Arc<Mutex<Option<KeyOutcome>>> = Arc::new(Mutex::new(None));

    let handler = ClientHandler {
        hostkey: hostkey.clone(),
        known_path,
        accept_fingerprint: opts.accept_fingerprint.clone(),
        outcome: outcome.clone(),
    };

    let config = Arc::new(client::Config {
        // 主动保活而不是靠空闲超时踢连接：挂机时定期 keepalive，连续多次无回应才断
        inactivity_timeout: None,
        keepalive_interval: Some(KEEPALIVE_INTERVAL),
        keepalive_max: KEEPALIVE_MAX_MISSED,
        ..Default::default()
    });

    let mut handle = match tokio::time::timeout(
        CONNECT_TIMEOUT,
        client::connect(config, (opts.host.as_str(), opts.port), handler),
    )
    .await
    {
        Err(_) => {
            return Err(ConnectError::other(format!(
                "连接超时：{} 秒内未建立连接，检查网络、端口或防火墙",
                CONNECT_TIMEOUT.as_secs()
            )))
        }
        Ok(Ok(h)) => h,
        Ok(Err(e)) => {
            let recorded = outcome.lock().ok().and_then(|g| g.clone());
            return Err(match recorded {
                Some(o) if o.state == KeyState::Unknown => ConnectError::HostKeyUnknown {
                    host: opts.host.clone(),
                    port: opts.port,
                    fingerprint: o.fingerprint.clone(),
                    key_type: o
                        .openssh
                        .split_whitespace()
                        .next()
                        .unwrap_or("unknown")
                        .to_string(),
                },
                Some(o) if o.state == KeyState::Mismatch => ConnectError::HostKeyMismatch {
                    host: opts.host.clone(),
                    port: opts.port,
                    fingerprint: o.fingerprint.clone(),
                    stored_fingerprint: o.stored_fingerprint.clone(),
                },
                _ => ConnectError::other(format!("连接失败：{e}")),
            });
        }
    };

    let fingerprint = outcome
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .map(|o| o.fingerprint)
        .unwrap_or_default();

    // 有私钥路径就走公钥认证，否则回落到密码认证
    let key_path = opts
        .key_path
        .as_deref()
        .map(str::trim)
        .filter(|p| !p.is_empty());

    let auth = match key_path {
        Some(path) => {
            let passphrase = opts
                .key_passphrase
                .as_deref()
                .filter(|p| !p.is_empty());
            let key = load_secret_key(path, passphrase)
                .map_err(|e| ConnectError::other(format!("读取私钥失败：{e}")))?;
            // RSA 私钥要挑服务器支持的最强哈希，否则老服务器会直接拒绝
            let hash = if key.algorithm().is_rsa() {
                handle
                    .best_supported_rsa_hash()
                    .await
                    .ok()
                    .flatten()
                    .flatten()
                    .or(Some(HashAlg::Sha256))
            } else {
                None
            };
            handle
                .authenticate_publickey(
                    opts.user.clone(),
                    PrivateKeyWithHashAlg::new(Arc::new(key), hash),
                )
                .await
                .map_err(|e| ConnectError::other(format!("私钥认证失败：{e}")))?
        }
        None => handle
            .authenticate_password(opts.user.clone(), opts.password.clone())
            .await
            .map_err(|e| ConnectError::other(format!("认证失败：{e}")))?,
    };

    if !auth.success() {
        return Err(ConnectError::other(match key_path {
            Some(_) => "认证失败：服务器拒绝了该私钥（确认公钥已加入 authorized_keys）",
            None => "认证失败：用户名或密码错误",
        }));
    }

    let mut channel = handle
        .channel_open_session()
        .await
        .map_err(|e| ConnectError::other(format!("打开会话通道失败：{e}")))?;

    channel
        .request_pty(
            true,
            TERM_TYPE,
            opts.cols.clamp(*PTY_COLS_RANGE.start(), *PTY_COLS_RANGE.end()),
            opts.rows.clamp(*PTY_ROWS_RANGE.start(), *PTY_ROWS_RANGE.end()),
            0,
            0,
            &[],
        )
        .await
        .map_err(|e| ConnectError::other(format!("申请 PTY 失败：{e}")))?;

    channel
        .request_shell(true)
        .await
        .map_err(|e| ConnectError::other(format!("启动 shell 失败：{e}")))?;

    let id = uuid::Uuid::new_v4().to_string();
    let (tx, mut rx) = mpsc::channel::<Cmd>(64);

    // 同一条连接上再开一个 sftp subsystem 通道；失败不阻断终端使用
    let slot = match sftp::open(&handle).await {
        Ok((session, cwd)) => sftp::Slot::Ready {
            session: Arc::new(session),
            cwd,
        },
        Err(e) => sftp::Slot::Failed { message: e },
    };
    state.set_slot(&id, slot);

    let app_handle: AppHandle = app.clone();
    let task_id = id.clone();

    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                msg = channel.wait() => match msg {
                    Some(ChannelMsg::Data { data }) => {
                        let _ = app_handle.emit(events::PTY_DATA, PtyData {
                            id: task_id.clone(),
                            data: B64.encode(&data[..]),
                        });
                    }
                    Some(ChannelMsg::ExtendedData { data, .. }) => {
                        let _ = app_handle.emit(events::PTY_DATA, PtyData {
                            id: task_id.clone(),
                            data: B64.encode(&data[..]),
                        });
                    }
                    Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break,
                    _ => {}
                },
                cmd = rx.recv() => match cmd {
                    Some(Cmd::Data(bytes)) => {
                        if channel.data(&bytes[..]).await.is_err() { break; }
                    }
                    Some(Cmd::Resize(cols, rows)) => {
                        let _ = channel.window_change(cols, rows, 0, 0).await;
                    }
                    Some(Cmd::Close) | None => break,
                },
            }
        }

        let _ = channel.close().await;
        let _ = app_handle.emit(events::PTY_EXIT, PtyExit { id: task_id });
    });

    state
        .sessions
        .lock()
        .map_err(|_| ConnectError::other("会话表锁定失败"))?
        .insert(id.clone(), SessionEntry { tx });

    Ok(ConnectResult {
        session_id: id,
        banner: format!("{}@{}:{}", opts.user, opts.host, opts.port),
        fingerprint,
    })
}

/// 把前端输入写进 PTY。
pub(crate) async fn write_input(
    state: &SshState,
    id: &str,
    data: String,
) -> Result<(), String> {
    match state.sender(id) {
        Some(tx) => tx
            .send(Cmd::Data(data.into_bytes()))
            .await
            .map_err(|_| "会话已关闭".to_string()),
        None => Err("会话不存在".into()),
    }
}

/// 终端尺寸变化，转发给服务端 PTY。
pub(crate) async fn resize(
    state: &SshState,
    id: &str,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    if let Some(tx) = state.sender(id) {
        let _ = tx.send(Cmd::Resize(cols.max(1), rows.max(1))).await;
    }
    Ok(())
}

/// 主动断开：移出会话表、丢弃 SFTP 通道、通知事件循环退出。
pub(crate) async fn disconnect(state: &SshState, id: &str) -> Result<(), String> {
    let entry = state
        .sessions
        .lock()
        .map_err(|_| "会话表锁定失败".to_string())?
        .remove(id);

    state.drop_sftp(id);

    if let Some(entry) = entry {
        let _ = entry.tx.send(Cmd::Close).await;
    }
    Ok(())
}

pub(crate) fn known_hosts_path_of(state: &SshState) -> String {
    state.known_path().display().to_string()
}

pub(crate) fn forget_host(
    state: &SshState,
    host: &str,
    port: u16,
) -> Result<(), String> {
    let hostkey = known_hosts::host_key(host, port);
    known_hosts::remove(state.known_path(), &hostkey)
        .map_err(|e| format!("写入 known_hosts 失败：{e}"))
}
