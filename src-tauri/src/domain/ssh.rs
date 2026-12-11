mod known_hosts;
pub(crate) mod forward;
mod proxy;
pub mod sftp;

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use russh::client;
use russh::client::Msg;
use russh::keys::agent::client::AgentClient;
use russh::keys::{load_secret_key, HashAlg, PrivateKeyWithHashAlg, PublicKey};
use russh::ChannelMsg;
use russh::Signer;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncRead, AsyncWrite};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, RwLock};
use tokio::time::timeout;

use crate::config::{
    CONNECT_TIMEOUT, DEFAULT_PTY_COLS, DEFAULT_PTY_ROWS, KEEPALIVE_INTERVAL,
    KEEPALIVE_MAX_MISSED, MAX_EXEC_BYTES, PTY_COLS_RANGE, PTY_ROWS_RANGE, TERM_TYPE,
};
use crate::events::{EventSink, PtyData, PtyExit};
use crate::error::{AppError, AppResult};

use super::sysmon::Prev;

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

/// 远端转发表：服务端替我们监听的端口 → 本机目标地址。
///
/// 通道是在 `Handler` 回调里被服务端推过来的，那里拿不到 `SshState`，
/// 所以这张表用 `Arc` 同时交给 `ClientHandler` 和 `SshState` 持有。
pub(crate) type RemoteTargets = Arc<Mutex<HashMap<u32, (String, u16)>>>;

/// TOFU 校验器：已知且一致 → 放行；已知但不一致 → 阻断；未知 → 阻断并回传指纹，等用户确认。
pub struct ClientHandler {
    hostkey: String,
    known_path: PathBuf,
    accept_fingerprint: Option<String>,
    outcome: Arc<Mutex<Option<KeyOutcome>>>,
    remote: RemoteTargets,
}

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(&mut self, key: &PublicKey) -> Result<bool, Self::Error> {
        let fingerprint = key.fingerprint(HashAlg::Sha256).to_string();
        let Ok(openssh) = key.to_openssh() else {
            return Ok(false);
        };

        let stored = known_hosts::lookup(&self.known_path, &self.hostkey);

        let (allowed, state, stored_fp) = if let Some(old) = stored {
            if old.trim() == openssh.trim() {
                (true, KeyState::Trusted, String::new())
            } else {
                let fp = PublicKey::from_openssh(old.trim()).map_or_else(
                    |_| "无法解析".to_string(),
                    |k| k.fingerprint(HashAlg::Sha256).to_string(),
                );
                (false, KeyState::Mismatch, fp)
            }
        } else {
            let accepted = self
                .accept_fingerprint
                .as_deref()
                .is_some_and(|fp| fp == fingerprint);
            if accepted {
                let _ = known_hosts::append(&self.known_path, &self.hostkey, &openssh);
                (true, KeyState::TrustedNew, String::new())
            } else {
                (false, KeyState::Unknown, String::new())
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

    /// 服务端在 `-R` 监听的端口上收到连接，把通道推过来：按端口查本机目标并接管。
    async fn server_channel_open_forwarded_tcpip(
        &mut self,
        channel: russh::Channel<Msg>,
        _connected_address: &str,
        connected_port: u32,
        _originator_address: &str,
        _originator_port: u32,
        _session: &mut client::Session,
    ) -> Result<(), Self::Error> {
        let target = self
            .remote
            .lock()
            .ok()
            .and_then(|m| m.get(&connected_port).cloned());
        // 表里没有说明规则刚被停掉，直接丢掉这条通道即可
        let Some((host, port)) = target else {
            return Ok(());
        };
        tokio::spawn(async move {
            let Ok(mut sock) = TcpStream::connect((host.as_str(), port)).await else {
                return;
            };
            let mut stream = channel.into_stream();
            let _ = tokio::io::copy_bidirectional(&mut stream, &mut sock).await;
        });
        Ok(())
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
    /// 用系统 ssh-agent 认证；打开后忽略密码与私钥路径
    #[serde(default)]
    pub use_agent: bool,
    /// 用户已确认过的主机指纹；第二次连接时回传，用于把公钥写入 `known_hosts`。
    #[serde(default)]
    pub accept_fingerprint: Option<String>,
    /// 首次申请 PTY 时的终端列数；由前端按容器实际尺寸算出，缺省回退 120
    #[serde(default = "default_cols")]
    pub cols: u32,
    /// 首次申请 PTY 时的终端行数；缺省回退 32
    #[serde(default = "default_rows")]
    pub rows: u32,
    /// 连接途径：不填等于直连
    #[serde(default)]
    pub proxy: Option<ProxySpec>,
}

/// 连接途径。三种形态共用一套握手与认证，只是底层字节流的来源不同。
///
/// `rename_all_fields` 不能省：enum 上的 `rename_all` 只改变体名，
/// 字段仍按 Rust 命名输出，前端发的 `keyPath` 会被静默忽略。
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(
    rename_all = "camelCase",
    rename_all_fields = "camelCase",
    tag = "kind"
)]
pub enum ProxySpec {
    /// 直连（显式写出来的默认值）
    Direct,
    /// 先连 SOCKS5 代理，再从代理里连目标；只支持无认证代理
    Socks5 { host: String, port: u16 },
    /// 跳板机：先登一台机器，再从它 `direct-tcpip` 到目标
    Jump {
        host: String,
        port: u16,
        #[serde(default = "default_user")]
        user: String,
        #[serde(default)]
        password: String,
        #[serde(default)]
        key_path: Option<String>,
        #[serde(default)]
        key_passphrase: Option<String>,
        /// 是否把跳板机密码存入系统凭据库（密码本身不落 sessions.json）
        #[serde(default)]
        save_password: bool,
    },
    /// 跳板链：`hops[0]` 是最外一层，依次往里穿，最后到目标。
    /// 单跳也走这里；`Jump` 只为读老 `sessions.json` 保留。
    Chain { hops: Vec<HopSpec> },
}

/// 链上的一跳，字段与单跳板机同构。
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HopSpec {
    pub host: String,
    #[serde(default = "default_port")]
    pub port: u16,
    #[serde(default = "default_user")]
    pub user: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub key_path: Option<String>,
    #[serde(default)]
    pub key_passphrase: Option<String>,
    #[serde(default)]
    pub save_password: bool,
}

fn default_port() -> u16 {
    22
}

fn default_user() -> String {
    "root".to_string()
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
    /// 端口转发：外层 key 是会话 id，内层是转发 id
    pub(crate) forwards: Mutex<HashMap<String, HashMap<String, forward::ForwardEntry>>>,
    /// `-R` 的端口映射，与 `ClientHandler` 持有同一个 `Arc`，回调里靠它找本地目标
    pub(crate) remotes: Mutex<HashMap<String, RemoteTargets>>,
    /// 资源监控的上次样本：CPU 与网卡是累计量，要靠前后两次做差才能得到占比与速率
    pub(crate) sysmon: Mutex<HashMap<String, Prev>>,
    known_path: PathBuf,
}

pub(crate) struct SessionEntry {
    tx: mpsc::Sender<Cmd>,
    /// 转发通道要用它开 `direct-tcpip`，所以连接句柄必须跟着会话一起活着。
    /// 用 `RwLock` 是因为 `-R` 的 `tcpip_forward` 要 `&mut`，其余调用都是 `&self`，读锁之间可并发。
    handle: Arc<RwLock<client::Handle<ClientHandler>>>,
}

impl Default for SshState {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            sftp: Mutex::new(HashMap::new()),
            forwards: Mutex::new(HashMap::new()),
            remotes: Mutex::new(HashMap::new()),
            sysmon: Mutex::new(HashMap::new()),
            known_path: known_hosts::default_path(),
        }
    }
}

impl SshState {
    pub(crate) fn sender(&self, id: &str) -> Option<mpsc::Sender<Cmd>> {
        self.sessions.lock().ok()?.get(id).map(|e| e.tx.clone())
    }

    /// 写入 `known_hosts` 的路径，供设置面板展示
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

    /// 取会话对应的连接句柄，端口转发靠它在同一条连接上开通道。
    pub(crate) fn handle(
        &self,
        id: &str,
    ) -> AppResult<Arc<RwLock<client::Handle<ClientHandler>>>> {
        self.sessions
            .lock()
            .map_err(|_| AppError::other("会话表锁定失败"))?
            .get(id)
            .map(|e| e.handle.clone())
            .ok_or_else(|| AppError::not_connected("会话不存在或已关闭"))
    }

    pub(crate) fn add_forward(&self, session_id: &str, entry: forward::ForwardEntry) {
        if let Ok(mut map) = self.forwards.lock() {
            map.entry(session_id.to_string())
                .or_default()
                .insert(entry.rule.id.clone(), entry);
        }
    }

    pub(crate) fn has_forward(&self, session_id: &str, forward_id: &str) -> bool {
        self.forwards.lock().is_ok_and(|m| {
            m.get(session_id)
                .is_some_and(|g| g.contains_key(forward_id))
        })
    }

    /// 取出一条转发：本地监听随 entry 一起停，远程监听的取消交给调用方（需要 async）。
    pub(crate) fn take_forward(&self, forward_id: &str) -> AppResult<forward::ForwardEntry> {
        let mut map = self
            .forwards
            .lock()
            .map_err(|_| AppError::other("转发表锁定失败"))?;
        let mut found = None;
        for group in map.values_mut() {
            if let Some(entry) = group.remove(forward_id) {
                found = Some(entry);
                break;
            }
        }
        found.ok_or_else(|| AppError::other("该转发不存在或已停止"))
    }

    pub(crate) fn list_forwards(&self, session_id: &str) -> Vec<forward::ForwardRule> {
        self.forwards
            .lock()
            .ok()
            .and_then(|m| {
                m.get(session_id)
                    .map(|g| g.values().map(|e| e.rule.clone()).collect())
            })
            .unwrap_or_default()
    }

    /// 会话断开时连带收掉转发，避免监听端口一直挂着却没人负责。
    pub(crate) fn drop_forwards(&self, session_id: &str) {
        if let Ok(mut map) = self.forwards.lock() {
            if let Some(group) = map.remove(session_id) {
                for (_, entry) in group {
                    entry.stop_local();
                }
            }
        }
    }

    /// 连接建立时把本次连接专用的远端转发表挂到会话上。
    pub(crate) fn set_remotes(&self, session_id: &str, targets: RemoteTargets) {
        if let Ok(mut map) = self.remotes.lock() {
            map.insert(session_id.to_string(), targets);
        }
    }

    pub(crate) fn remotes_of(&self, session_id: &str) -> AppResult<RemoteTargets> {
        self.remotes
            .lock()
            .map_err(|_| AppError::other("远端转发表锁定失败"))?
            .get(session_id)
            .cloned()
            .ok_or_else(|| AppError::not_connected("会话不存在或已关闭"))
    }

    pub(crate) fn drop_remotes(&self, session_id: &str) {
        if let Ok(mut map) = self.remotes.lock() {
            map.remove(session_id);
        }
    }

    /// 取走上次的采样样本：取出即清空，两次采样自然串行，区间不会算重。
    pub(crate) fn take_prev_sample(&self, session_id: &str) -> Option<Prev> {
        self.sysmon.lock().ok()?.remove(session_id)
    }

    pub(crate) fn set_prev_sample(&self, session_id: &str, prev: Prev) {
        if let Ok(mut map) = self.sysmon.lock() {
            map.insert(session_id.to_string(), prev);
        }
    }

    pub(crate) fn drop_prev_sample(&self, session_id: &str) {
        if let Ok(mut map) = self.sysmon.lock() {
            map.remove(session_id);
        }
    }
}

// ---------------------------------------------------------------- 连接阶段

/// 客户端配置：主动保活，不靠服务端空闲超时踢人。
fn client_config() -> Arc<client::Config> {
    Arc::new(client::Config {
        inactivity_timeout: None,
        keepalive_interval: Some(KEEPALIVE_INTERVAL),
        keepalive_max: KEEPALIVE_MAX_MISSED,
        ..Default::default()
    })
}

/// 每台主机一份 TOFU 校验器：指纹按 `host:port` 读 `known_hosts`。
fn handler_for(
    state: &SshState,
    host: &str,
    port: u16,
    accept_fingerprint: Option<String>,
    outcome: &Arc<Mutex<Option<KeyOutcome>>>,
    remote: &RemoteTargets,
) -> ClientHandler {
    ClientHandler {
        hostkey: known_hosts::host_key(host, port),
        known_path: state.known_path.clone(),
        accept_fingerprint,
        outcome: outcome.clone(),
        remote: remote.clone(),
    }
}

/// 把握手错误翻成结构化错误：主机密钥问题要让前端能弹确认框。
fn connect_error(
    outcome: &Arc<Mutex<Option<KeyOutcome>>>,
    host: &str,
    port: u16,
    err: &russh::Error,
) -> AppError {
    let recorded = outcome.lock().ok().and_then(|g| g.clone());
    match recorded {
        Some(o) if o.state == KeyState::Unknown => AppError::HostKeyUnknown {
            host: host.to_string(),
            port,
            fingerprint: o.fingerprint,
            key_type: o
                .openssh
                .split_whitespace()
                .next()
                .unwrap_or("unknown")
                .to_string(),
        },
        Some(o) if o.state == KeyState::Mismatch => AppError::HostKeyMismatch {
            host: host.to_string(),
            port,
            fingerprint: o.fingerprint,
            stored_fingerprint: o.stored_fingerprint,
        },
        _ => AppError::other(format!("连接失败：{err}")),
    }
}

fn timeout_error(host: &str, port: u16) -> AppError {
    AppError::other(format!(
        "连接 {host}:{port} 超时：{} 秒内未建立连接，检查网络、端口或防火墙",
        CONNECT_TIMEOUT.as_secs()
    ))
}

/// 直连一台主机（带超时）。
async fn open_direct(
    state: &SshState,
    host: &str,
    port: u16,
    accept_fingerprint: Option<String>,
    outcome: &Arc<Mutex<Option<KeyOutcome>>>,
    remote: &RemoteTargets,
) -> AppResult<client::Handle<ClientHandler>> {
    let handler = handler_for(state, host, port, accept_fingerprint, outcome, remote);
    let addr = (host.to_string(), port);
    match tokio::time::timeout(
        CONNECT_TIMEOUT,
        client::connect(client_config(), addr, handler),
    )
    .await
    {
        Err(_) => Err(timeout_error(host, port)),
        Ok(Err(e)) => Err(connect_error(outcome, host, port, &e)),
        Ok(Ok(handle)) => Ok(handle),
    }
}

/// 在任意已就绪的字节流上跑 SSH 握手（SOCKS5 代理、跳板机通道都走这里）。
async fn open_via_stream<R>(
    state: &SshState,
    host: &str,
    port: u16,
    accept_fingerprint: Option<String>,
    outcome: &Arc<Mutex<Option<KeyOutcome>>>,
    remote: &RemoteTargets,
    stream: R,
) -> AppResult<client::Handle<ClientHandler>>
where
    R: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let handler = handler_for(state, host, port, accept_fingerprint, outcome, remote);
    match tokio::time::timeout(
        CONNECT_TIMEOUT,
        client::connect_stream(client_config(), stream, handler),
    )
    .await
    {
        Err(_) => Err(timeout_error(host, port)),
        Ok(Err(e)) => Err(connect_error(outcome, host, port, &e)),
        Ok(Ok(handle)) => Ok(handle),
    }
}

/// 按 `proxy` 选择底层流：直连、SOCKS5 代理或跳板机。
async fn open_any(
    state: &SshState,
    opts: &ConnectOpts,
    outcome: &Arc<Mutex<Option<KeyOutcome>>>,
    remote: &RemoteTargets,
) -> AppResult<client::Handle<ClientHandler>> {
    match opts.proxy.as_ref() {
        None | Some(ProxySpec::Direct) => {
            open_direct(
                state,
                &opts.host,
                opts.port,
                opts.accept_fingerprint.clone(),
                outcome,
                remote,
            )
            .await
        }
        Some(ProxySpec::Socks5 { host, port }) => {
            let stream = proxy::socks5_stream(host, *port, &opts.host, opts.port).await?;
            open_via_stream(
                state,
                &opts.host,
                opts.port,
                opts.accept_fingerprint.clone(),
                outcome,
                remote,
                stream,
            )
            .await
        }
        Some(ProxySpec::Jump { .. }) => open_via_jump(state, opts, outcome, remote).await,
        Some(ProxySpec::Chain { hops }) => {
            open_via_chain(state, opts, hops, outcome, remote).await
        }
    }
}

/// 一跳的认证参数：沿用目标会话的用 agent 开关，其余取这一跳自己的。
fn hop_opts(hop: &HopSpec, target: &ConnectOpts) -> ConnectOpts {
    ConnectOpts {
        host: hop.host.clone(),
        port: hop.port,
        user: hop.user.clone(),
        password: hop.password.clone(),
        key_path: hop.key_path.clone(),
        key_passphrase: hop.key_passphrase.clone(),
        accept_fingerprint: target.accept_fingerprint.clone(),
        cols: target.cols,
        rows: target.rows,
        use_agent: target.use_agent,
        proxy: None,
    }
}

/// 主机密钥结果是一块共享的「最近一次握手结论」，换下一跳前清掉，
/// 免得某一跳在密钥检查之前就失败时，把上一跳的结论当成自己的报出去。
fn clear_outcome(outcome: &Arc<Mutex<Option<KeyOutcome>>>) {
    if let Ok(mut guard) = outcome.lock() {
        *guard = None;
    }
}

/// 多跳链：从本机直连第一跳，之后每一跳都从上一条 SSH 通道里 `direct-tcpip` 出去。
async fn open_via_chain(
    state: &SshState,
    opts: &ConnectOpts,
    hops: &[HopSpec],
    outcome: &Arc<Mutex<Option<KeyOutcome>>>,
    remote: &RemoteTargets,
) -> AppResult<client::Handle<ClientHandler>> {
    let Some((first, rest)) = hops.split_first() else {
        return Err(AppError::other("跳板链是空的：至少需要一跳"));
    };

    clear_outcome(outcome);
    let mut handle = open_direct(
        state,
        &first.host,
        first.port,
        opts.accept_fingerprint.clone(),
        outcome,
        remote,
    )
    .await?;
    authenticate(&mut handle, &hop_opts(first, opts))
        .await
        .map_err(|e| AppError::other(format!("第一跳 {} 认证失败：{e}", hop_label(first))))?;

    for (idx, hop) in rest.iter().enumerate() {
        let channel = handle
            .channel_open_direct_tcpip(hop.host.clone(), u32::from(hop.port), "127.0.0.1", 0)
            .await
            .map_err(|e| {
                AppError::other(format!(
                    "第 {} 跳无法连到 {}：{e}（检查上一跳能否访问该地址）",
                    idx + 1,
                    hop_label(hop)
                ))
            })?;
        clear_outcome(outcome);
        let mut next = open_via_stream(
            state,
            &hop.host,
            hop.port,
            opts.accept_fingerprint.clone(),
            outcome,
            remote,
            channel.into_stream(),
        )
        .await?;
        authenticate(&mut next, &hop_opts(hop, opts))
            .await
            .map_err(|e| AppError::other(format!("第 {} 跳 {} 认证失败：{e}", idx + 1, hop_label(hop))))?;
        handle = next;
    }

    let channel = handle
        .channel_open_direct_tcpip(opts.host.clone(), u32::from(opts.port), "127.0.0.1", 0)
        .await
        .map_err(|e| {
            AppError::other(format!(
                "最后一跳无法连到目标 {}:{}：{e}",
                opts.host, opts.port
            ))
        })?;
    clear_outcome(outcome);
    open_via_stream(
        state,
        &opts.host,
        opts.port,
        opts.accept_fingerprint.clone(),
        outcome,
        remote,
        channel.into_stream(),
    )
    .await
}

fn hop_label(hop: &HopSpec) -> String {
    format!("{}@{}:{}", hop.user, hop.host, hop.port)
}

/// 跳板机：先按普通 SSH 登上去，再从它开一条 `direct-tcpip` 到目标，把通道当成 socket。
async fn open_via_jump(
    state: &SshState,
    opts: &ConnectOpts,
    outcome: &Arc<Mutex<Option<KeyOutcome>>>,
    remote: &RemoteTargets,
) -> AppResult<client::Handle<ClientHandler>> {
    let Some(ProxySpec::Jump {
        host,
        port,
        user,
        password,
        key_path,
        key_passphrase,
        ..
    }) = opts.proxy.as_ref()
    else {
        return Err(AppError::other("内部错误：跳板机参数缺失"));
    };

    let mut jump =
        open_direct(state, host, *port, opts.accept_fingerprint.clone(), outcome, remote).await?;
    let jump_opts = ConnectOpts {
        host: host.clone(),
        port: *port,
        user: user.clone(),
        password: password.clone(),
        key_path: key_path.clone(),
        key_passphrase: key_passphrase.clone(),
        accept_fingerprint: opts.accept_fingerprint.clone(),
        cols: opts.cols,
        rows: opts.rows,
        use_agent: opts.use_agent,
        proxy: None,
    };
    authenticate(&mut jump, &jump_opts)
        .await
        .map_err(|e| AppError::other(format!("跳板机 {host}:{port} 认证失败：{e}")))?;

    let channel = jump
        .channel_open_direct_tcpip(opts.host.clone(), u32::from(opts.port), "127.0.0.1", 0)
        .await
        .map_err(|e| {
            AppError::other(format!(
                "跳板机 {host}:{port} 无法连到 {}:{}：{e}",
                opts.host, opts.port
            ))
        })?;

    // 通道自己持有发送端：跳板机句柄在这里 drop 掉，连接照样能用
    clear_outcome(outcome);
    open_via_stream(
        state,
        &opts.host,
        opts.port,
        opts.accept_fingerprint.clone(),
        outcome,
        remote,
        channel.into_stream(),
    )
    .await
}

/// 认证阶段：走 agent、私钥，最后回落到密码。
async fn authenticate(
    handle: &mut client::Handle<ClientHandler>,
    opts: &ConnectOpts,
) -> AppResult<()> {
    if opts.use_agent {
        return authenticate_agent(handle, opts).await;
    }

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
                .map_err(|e| AppError::other(format!("读取私钥失败：{e}")))?;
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
                .map_err(|e| AppError::other(format!("私钥认证失败：{e}")))?
        }
        None => handle
            .authenticate_password(opts.user.clone(), opts.password.clone())
            .await
            .map_err(|e| AppError::other(format!("认证失败：{e}")))?,
    };

    if auth.success() {
        return Ok(());
    }
    Err(AppError::other(match key_path {
        Some(_) => "认证失败：服务器拒绝了该私钥（确认公钥已加入 authorized_keys）",
        None => "认证失败：用户名或密码错误",
    }))
}

/// Windows 上 OpenSSH 的 agent 监听在这个命名管道上。
#[cfg(windows)]
const AGENT_PIPE: &str = r"\\.\pipe\openssh-ssh-agent";

/// 用系统 ssh-agent 认证：把 agent 里的身份逐个试一遍，命中即停。
///
/// 私钥和口令都由 agent 保管，这里两者都不需要 —— 这也是「不想每次敲口令」
/// 最实用的解法。
async fn authenticate_agent(
    handle: &mut client::Handle<ClientHandler>,
    opts: &ConnectOpts,
) -> AppResult<()> {
    #[cfg(unix)]
    {
        let mut agent = AgentClient::connect_env().await.map_err(|e| {
            AppError::other(format!(
                "连接 ssh-agent 失败：{e}（确认 SSH_AUTH_SOCK 已设置、agent 正在运行）"
            ))
        })?;
        let keys = agent
            .request_identities()
            .await
            .map_err(|e| AppError::other(format!("读取 ssh-agent 身份失败：{e}")))?;
        try_agent_keys(handle, &opts.user, keys, &mut agent).await
    }
    #[cfg(windows)]
    {
        let mut agent = AgentClient::connect_named_pipe(AGENT_PIPE)
            .await
            .map_err(|e| {
                AppError::other(format!(
                    "连接 ssh-agent 失败：{e}（确认「OpenSSH Authentication Agent」服务已启动）"
                ))
            })?;
        let keys = agent
            .request_identities()
            .await
            .map_err(|e| AppError::other(format!("读取 ssh-agent 身份失败：{e}")))?;
        try_agent_keys(handle, &opts.user, keys, &mut agent).await
    }
}

async fn try_agent_keys<S: Signer>(
    handle: &mut client::Handle<ClientHandler>,
    user: &str,
    keys: Vec<PublicKey>,
    agent: &mut S,
) -> AppResult<()> {
    if keys.is_empty() {
        return Err("ssh-agent 里没有身份：先 ssh-add 一把私钥再连".into());
    }
    let total = keys.len();
    for key in keys {
        // 某把身份的签名算法不被服务端接受时换下一把，而不是整体失败
        if let Ok(res) = handle
            .authenticate_publickey_with(user.to_string(), key, None, agent)
            .await
        {
            if res.success() {
                return Ok(());
            }
        }
    }
    Err(format!("ssh-agent 的 {total} 把身份都被拒绝：确认对应公钥已在 authorized_keys 里").into())
}

// ---------------------------------------------------------------- 命令

/// 在会话上开一个 `exec` 通道跑一条命令，把输出收集成字符串。
///
/// 资源采样、端口扫描都走它：不新建连接、不占用终端，输出有 `MAX_EXEC_BYTES`
/// 硬上限，超时由调用方给。远端没有这个命令时返回空串而不是报错，调用方自己
/// 判断"这段没输出"该怎么降级。
///
/// # Errors
///
/// 会话已断开、通道打不开、命令下发失败，或超过 `deadline` 没有收完。
pub(crate) async fn exec_collect(
    state: &SshState,
    id: &str,
    cmd: &str,
    deadline: Duration,
) -> AppResult<String> {
    let handle = state.handle(id)?;
    let mut channel = {
        let h = handle.read().await;
        h.channel_open_session()
            .await
            .map_err(|e| AppError::other(format!("打开命令通道失败：{e}")))?
    };

    channel
        .exec(true, cmd)
        .await
        .map_err(|e| AppError::other(format!("执行远端命令失败：{e}")))?;

    let mut out: Vec<u8> = Vec::with_capacity(8 * 1024);
    let collect = async {
        while let Some(msg) = channel.wait().await {
            match msg {
                ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. } => {
                    out.extend_from_slice(&data);
                    if out.len() >= MAX_EXEC_BYTES {
                        break;
                    }
                }
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => {}
            }
        }
    };

    timeout(deadline, collect)
        .await
        .map_err(|_| AppError::other("执行远端命令超时"))?;

    Ok(String::from_utf8_lossy(&out).into_owned())
}

/// 一次性的 `exec` 结果。批量执行要区分正常输出与报错、还要看远端退出码，
/// 所以 stdout / stderr 分开收，不像 `exec_collect` 那样混成一个字符串。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecOutput {
    pub stdout: String,
    pub stderr: String,
    /// 远端 shell 给的退出码；通道没回 `ExitStatus` 时为 -1
    pub exit_code: i32,
}

/// 建一条一次性连接、跑一条命令、收完输出就断开。
///
/// 与 `connect` 的区别：不申请 PTY、不起 shell、不登记进会话表 —— 批量执行
/// 可能同时摸十几台机器，每台都占一个标签没有意义，用完即弃。
///
/// 主机密钥仍然照常校验：未知或变更直接报错，不让"批量执行"变成绕过 TOFU 的口子。
pub(crate) async fn exec_once(
    state: &SshState,
    opts: &ConnectOpts,
    cmd: &str,
    deadline: Duration,
) -> AppResult<ExecOutput> {
    let outcome: Arc<Mutex<Option<KeyOutcome>>> = Arc::new(Mutex::new(None));
    let remotes: RemoteTargets = Arc::new(Mutex::new(HashMap::new()));
    let mut handle = open_any(state, opts, &outcome, &remotes).await?;
    authenticate(&mut handle, opts).await?;

    let mut channel = handle
        .channel_open_session()
        .await
        .map_err(|e| AppError::other(format!("打开命令通道失败：{e}")))?;
    channel
        .exec(true, cmd)
        .await
        .map_err(|e| AppError::other(format!("执行远端命令失败：{e}")))?;

    let mut stdout: Vec<u8> = Vec::with_capacity(4 * 1024);
    let mut stderr: Vec<u8> = Vec::with_capacity(1024);
    let mut exit_code: i32 = -1;

    let collect = async {
        while let Some(msg) = channel.wait().await {
            match msg {
                ChannelMsg::Data { data } => {
                    stdout.extend_from_slice(&data);
                    if stdout.len() + stderr.len() >= MAX_EXEC_BYTES {
                        break;
                    }
                }
                ChannelMsg::ExtendedData { data, .. } => {
                    stderr.extend_from_slice(&data);
                    if stdout.len() + stderr.len() >= MAX_EXEC_BYTES {
                        break;
                    }
                }
                ChannelMsg::ExitStatus { exit_status } => {
                    // 退出码在协议里是 u32，实际值域只有 0-255；取 i32 是为了
                    // 用一个 -1 表示"远端没回退出码"，用 try_from 而不是 as，避免溢出语义
                    exit_code = i32::try_from(exit_status).unwrap_or(-1);
                }
                ChannelMsg::Eof | ChannelMsg::Close => break,
                _ => {}
            }
        }
    };

    timeout(deadline, collect)
        .await
        .map_err(|_| AppError::other("执行远端命令超时"))?;

    Ok(ExecOutput {
        stdout: String::from_utf8_lossy(&stdout).into_owned(),
        stderr: String::from_utf8_lossy(&stderr).into_owned(),
        exit_code,
    })
}

/// 建立连接并启动 PTY 事件循环。
///
/// 只做业务：参数解包、错误映射、事件转发都在 `commands::ssh` 里完成。
pub(crate) async fn connect(
    sink: Arc<dyn EventSink>,
    state: &SshState,
    opts: ConnectOpts,
) -> AppResult<ConnectResult> {
    if opts.host.trim().is_empty() {
        return Err(AppError::other("主机地址不能为空"));
    }

    let outcome: Arc<Mutex<Option<KeyOutcome>>> = Arc::new(Mutex::new(None));
    // `-R` 的端口映射：本次连接独享，网络层建好之前就要交给 handler
    let remotes: RemoteTargets = Arc::new(Mutex::new(HashMap::new()));
    let mut handle = open_any(state, &opts, &outcome, &remotes).await?;

    let fingerprint = outcome
        .lock()
        .ok()
        .and_then(|g| g.clone())
        .map(|o| o.fingerprint)
        .unwrap_or_default();

    authenticate(&mut handle, &opts).await?;

    // 转发通道要在同一条连接上开，句柄交给会话表托管到断开为止
    let handle = Arc::new(RwLock::new(handle));

    let mut channel = {
        let h = handle.read().await;
        h.channel_open_session()
            .await
            .map_err(|e| AppError::other(format!("打开会话通道失败：{e}")))?
    };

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
        .map_err(|e| AppError::other(format!("申请 PTY 失败：{e}")))?;

    channel
        .request_shell(true)
        .await
        .map_err(|e| AppError::other(format!("启动 shell 失败：{e}")))?;

    let id = uuid::Uuid::new_v4().to_string();
    let (tx, mut rx) = mpsc::channel::<Cmd>(64);

    // 同一条连接上再开一个 sftp subsystem 通道；失败不阻断终端使用
    let slot = {
        let h = handle.read().await;
        match sftp::open(&h).await {
            Ok((session, cwd)) => sftp::Slot::Ready {
                session: Arc::new(session),
                cwd,
            },
            Err(e) => sftp::Slot::Failed {
                message: e.to_string(),
            },
        }
    };
    state.set_slot(&id, slot);

    let sink_for_task = sink.clone();
    let task_id = id.clone();

    tokio::spawn(async move {
        loop {
            tokio::select! {
                msg = channel.wait() => match msg {
                    Some(ChannelMsg::Data { data } | ChannelMsg::ExtendedData { data, .. }) => {
                        sink_for_task.pty_data(PtyData {
                            id: task_id.clone(),
                            data: B64.encode(&data[..]),
                        });
                    }
                    Some(ChannelMsg::Eof | ChannelMsg::Close) | None => break,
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
        sink_for_task.pty_exit(PtyExit { id: task_id });
    });

    state
        .sessions
        .lock()
        .map_err(|_| AppError::other("会话表锁定失败"))?
        .insert(id.clone(), SessionEntry { tx, handle });
    state.set_remotes(&id, remotes);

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
) -> AppResult<()> {
    match state.sender(id) {
        Some(tx) => tx
            .send(Cmd::Data(data.into_bytes()))
            .await
            .map_err(|_| AppError::not_connected("会话已关闭")),
        None => Err("会话不存在".into()),
    }
}

/// 终端尺寸变化，转发给服务端 PTY。
pub(crate) async fn resize(
    state: &SshState,
    id: &str,
    cols: u32,
    rows: u32,
) -> AppResult<()> {
    if let Some(tx) = state.sender(id) {
        let _ = tx.send(Cmd::Resize(cols.max(1), rows.max(1))).await;
    }
    Ok(())
}

/// 主动断开：移出会话表、丢弃 SFTP 通道、通知事件循环退出。
pub(crate) async fn disconnect(state: &SshState, id: &str) -> AppResult<()> {
    let entry = state
        .sessions
        .lock()
        .map_err(|_| "会话表锁定失败".to_string())?
        .remove(id);

    state.drop_sftp(id);
    // 会话没了，它开的转发也不该继续监听
    state.drop_forwards(id);
    state.drop_remotes(id);
    // 采样样本一并丢掉，重连后从零开始算
    state.drop_prev_sample(id);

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
) -> AppResult<()> {
    let hostkey = known_hosts::host_key(host, port);
    known_hosts::remove(state.known_path(), &hostkey)
        .map_err(|e| AppError::other(format!("写入 known_hosts 失败：{e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chain_parses_camel_case_and_defaults_port() {
        let json = r#"{"kind":"chain","hops":[
            {"host":"bastion-1","port":22,"user":"ops","keyPath":"/k/id"},
            {"host":"bastion-2","user":"root"}
        ]}"#;
        let spec: ProxySpec = serde_json::from_str(json).expect("chain 应能解析");
        let ProxySpec::Chain { hops } = spec else {
            panic!("应解析成 Chain");
        };
        assert_eq!(hops.len(), 2);
        assert_eq!(hops[0].user, "ops");
        assert_eq!(hops[0].key_path.as_deref(), Some("/k/id"));
        assert_eq!(hops[1].port, 22, "缺省端口补 22");
    }

    #[test]
    fn old_jump_variant_still_parses() {
        let json = r#"{"kind":"jump","host":"bastion","port":2222,"user":"ops","password":"p"}"#;
        let spec: ProxySpec = serde_json::from_str(json).expect("老配置仍要能读");
        assert!(matches!(spec, ProxySpec::Jump { port: 2222, .. }));
    }

    #[test]
    fn hop_opts_keeps_agent_switch_from_target() {
        let hop = HopSpec {
            host: "bastion".into(),
            port: 22,
            user: "ops".into(),
            password: String::new(),
            key_path: None,
            key_passphrase: None,
            save_password: false,
        };
        let target = ConnectOpts {
            host: "10.0.0.9".into(),
            port: 22,
            user: "root".into(),
            password: String::new(),
            key_path: None,
            key_passphrase: None,
            use_agent: true,
            accept_fingerprint: Some("SHA256:abc".into()),
            cols: 120,
            rows: 32,
            proxy: None,
        };
        let o = hop_opts(&hop, &target);
        assert!(o.use_agent);
        assert_eq!(o.accept_fingerprint.as_deref(), Some("SHA256:abc"));
        assert_eq!(o.host, "bastion");
    }
}
