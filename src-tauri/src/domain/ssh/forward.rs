//! 端口转发：本地转发（等价 `ssh -L`）与动态转发（等价 `ssh -D`，SOCKS5）。
//!
//! 两者都只在本机监听，真正的出站连接由远端代为发起：
//! 本地转发把每条 TCP 连接原样接到 `direct-tcpip` 通道上，
//! 动态转发先跑一遍 SOCKS5 握手拿到目标地址，再照做。
//!
//! 监听循环的生命周期绑在 `ForwardEntry` 上：把它从表里取出来 drop 掉，
//! `oneshot` 通道断开、`select!` 立即跳出，`listener` 随之释放端口。

use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;

use russh::client::Handle;
use serde::{Deserialize, Serialize};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{oneshot, RwLock};

use super::{ClientHandler, SshState};
use crate::config::FORWARD_BIND_HOST;
use crate::error::{AppError, AppResult};

// SOCKS5 回复码（RFC 1928 §6）
const SOCKS5_OK: u8 = 0x00;
const SOCKS5_REFUSED: u8 = 0x05;
const SOCKS5_CMD_UNSUPPORTED: u8 = 0x07;
const SOCKS5_ATYP_UNSUPPORTED: u8 = 0x08;
const SOCKS5_NO_ACCEPTABLE: u8 = 0xFF;

/// 转发类型：本地固定目标 / 动态（按 SOCKS5 请求逐条决定目标）/ 远程（`-R`）。
#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ForwardKind {
    Local,
    Dynamic,
    /// 由服务端监听，连进来的流量回灌到本机
    Remote,
}

impl ForwardKind {
    fn label(self) -> &'static str {
        match self {
            Self::Local => "本地转发",
            Self::Dynamic => "动态转发",
            Self::Remote => "远程转发",
        }
    }

    /// `-R` 是唯一"监听在远端"的类型，端口冲突也只能由远端报错。
    fn is_remote(self) -> bool {
        matches!(self, Self::Remote)
    }
}

/// 一条转发规则。`id` 由后端补齐，前端新建时留空即可。
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForwardRule {
    #[serde(default)]
    pub id: String,
    pub kind: ForwardKind,
    /// 本地监听地址，默认只绑 127.0.0.1，避免把内网裸奔到公网
    #[serde(default = "default_bind")]
    pub bind_host: String,
    pub bind_port: u16,
    /// 本地转发的目标；动态转发忽略
    #[serde(default)]
    pub dest_host: String,
    #[serde(default = "default_dest_port")]
    pub dest_port: u16,
}

fn default_bind() -> String {
    FORWARD_BIND_HOST.to_string()
}

fn default_dest_port() -> u16 {
    22
}

impl ForwardRule {
    /// 人能一眼看懂的一行描述，错误提示与前端列表复用同一份文案。
    pub(crate) fn describe(&self) -> String {
        match self.kind {
            ForwardKind::Local => format!(
                "{}:{} → {}:{}",
                self.bind_host, self.bind_port, self.dest_host, self.dest_port
            ),
            ForwardKind::Dynamic => format!("{}:{} → SOCKS5", self.bind_host, self.bind_port),
            ForwardKind::Remote => format!(
                "远端 {}:{} → 本机 {}:{}",
                self.bind_host, self.bind_port, self.dest_host, self.dest_port
            ),
        }
    }
}

/// 进程内保存的转发：规则 + 停表器（发一次信号，监听循环即退出）。
pub(crate) struct ForwardEntry {
    pub(crate) rule: ForwardRule,
    stop: oneshot::Sender<()>,
    /// 远程转发要额外记住"让谁别再监听"，其余类型为 `None`
    remote: Option<RemoteStop>,
    /// 所属会话；停止远程转发时要靠它把映射从会话的表里摘掉
    session: String,
}

/// 取消远程转发的凭据：只在本机没有监听，必须显式通知服务端。
struct RemoteStop {
    handle: Arc<RwLock<Handle<ClientHandler>>>,
    addr: String,
    port: u16,
}

impl ForwardEntry {
    /// 断开连接时的收尾：只拆本地监听即可，远端监听会随 SSH 连接一起消失。
    pub(crate) fn stop_local(self) {
        let _ = self.stop.send(());
    }

    /// 用户主动停止：本地监听和远端监听都要收掉。
    async fn stop(self) {
        let _ = self.stop.send(());
        if let Some(remote) = self.remote {
            let handle = remote.handle.write().await;
            let _ = handle
                .cancel_tcpip_forward(remote.addr, u32::from(remote.port))
                .await;
        }
    }
}

/// 开始监听并接管连接。返回补全了 `id` 的规则，前端据此入列表。
pub(crate) async fn start(
    state: &SshState,
    session_id: &str,
    mut rule: ForwardRule,
) -> AppResult<ForwardRule> {
    let handle = state.handle(session_id)?;

    rule.bind_host = rule.bind_host.trim().to_string();
    if rule.bind_host.is_empty() {
        // 远端监听默认也只绑回环：绑 0.0.0.0 等于把端口摊到那台机器的所有网卡
        rule.bind_host = default_bind();
    }
    rule.dest_host = rule.dest_host.trim().to_string();
    if rule.kind != ForwardKind::Dynamic {
        if rule.dest_host.is_empty() {
            return Err(if rule.kind.is_remote() {
                "本机目标地址不能为空"
            } else {
                "目标主机不能为空"
            }
            .into());
        }
        if rule.dest_port == 0 {
            return Err("目标端口不能为空".into());
        }
    }
    if rule.bind_port == 0 {
        return Err(if rule.kind.is_remote() {
            "远端端口不能为空"
        } else {
            "本地端口不能为空"
        }
        .into());
    }

    if rule.id.trim().is_empty() {
        rule.id = uuid::Uuid::new_v4().to_string();
    }
    if state.has_forward(session_id, &rule.id) {
        return Err("该转发已经开启".into());
    }

    if rule.kind.is_remote() {
        return start_remote(state, session_id, rule, handle).await;
    }

    let bind = format!("{}:{}", rule.bind_host, rule.bind_port);
    let listener = TcpListener::bind(&bind)
        .await
        .map_err(|e| bind_error(&bind, &e))?;

    let (stop_tx, mut stop_rx) = oneshot::channel::<()>();
    let task_rule = rule.clone();
    tokio::spawn(async move {
        loop {
            tokio::select! {
                _ = &mut stop_rx => break,
                accepted = listener.accept() => {
                    let Ok((socket, peer)) = accepted else { break };
                    let handle = handle.clone();
                    let rule = task_rule.clone();
                    // 单条连接失败只影响这一条，不打断监听
                    tokio::spawn(async move {
                        let _ = serve(handle, socket, peer, rule).await;
                    });
                }
            }
        }
        // listener 随任务结束一起 drop，端口立刻可被重新绑定
    });

    state.add_forward(
        session_id,
        ForwardEntry {
            rule: rule.clone(),
            stop: stop_tx,
            remote: None,
            session: session_id.to_string(),
        },
    );
    Ok(rule)
}

/// `-R`：请服务端监听，本地不 bind，连接由 `ClientHandler` 回调推进来。
async fn start_remote(
    state: &SshState,
    session_id: &str,
    mut rule: ForwardRule,
    handle: Arc<RwLock<Handle<ClientHandler>>>,
) -> AppResult<ForwardRule> {
    let granted = {
        let mut h = handle.write().await;
        h.tcpip_forward(rule.bind_host.clone(), u32::from(rule.bind_port))
            .await
            .map_err(|e| {
                AppError::other(format!(
                    "远端拒绝监听 {}:{}：{e}（端口可能已被占用，或该账号不允许转发）",
                    rule.bind_host, rule.bind_port
                ))
            })?
    };
    // 请求端口为 0 时由服务端分配，用返回值回填
    if let Ok(assigned) = u16::try_from(granted) {
        if assigned != 0 {
            rule.bind_port = assigned;
        }
    }

    let targets = state.remotes_of(session_id)?;
    if let Ok(mut map) = targets.lock() {
        map.insert(
            u32::from(rule.bind_port),
            (rule.dest_host.clone(), rule.dest_port),
        );
    }

    // 远程转发没有本地循环，保留 sender 只为和本地转发共用同一个 `ForwardEntry`
    let (stop_tx, _) = oneshot::channel::<()>();
    state.add_forward(
        session_id,
        ForwardEntry {
            rule: rule.clone(),
            stop: stop_tx,
            remote: Some(RemoteStop {
                handle,
                addr: rule.bind_host.clone(),
                port: rule.bind_port,
            }),
            session: session_id.to_string(),
        },
    );
    Ok(rule)
}

/// 停止某条转发：本地监听靠信号退出，远程监听要显式通知服务端。
pub(crate) async fn stop(state: &SshState, forward_id: &str) -> AppResult<()> {
    let entry = state.take_forward(forward_id)?;
    if entry.rule.kind.is_remote() {
        if let Ok(targets) = state.remotes_of(&entry.session) {
            if let Ok(mut map) = targets.lock() {
                map.remove(&u32::from(entry.rule.bind_port));
            }
        }
    }
    entry.stop().await;
    Ok(())
}

/// 列出某个会话仍在运行的转发。
pub(crate) fn list(state: &SshState, session_id: &str) -> Vec<ForwardRule> {
    state.list_forwards(session_id)
}

/// 处理一条进来的本地连接：开通道 → 必要时回 SOCKS5 应答 → 双向搬运。
async fn serve(
    handle: Arc<RwLock<Handle<ClientHandler>>>,
    mut socket: TcpStream,
    peer: SocketAddr,
    rule: ForwardRule,
) -> AppResult<()> {
    let (host, port) = match rule.kind {
        ForwardKind::Local => (rule.dest_host.clone(), rule.dest_port),
        ForwardKind::Dynamic => socks5_request(&mut socket).await?,
        // 远程转发不进这个循环：流量由 handler 回调直接接管
        ForwardKind::Remote => return Ok(()),
    };

    let opened = {
        let h = handle.read().await;
        h.channel_open_direct_tcpip(
            host.clone(),
            u32::from(port),
            peer.ip().to_string(),
            u32::from(peer.port()),
        )
        .await
    };

    let channel = match opened {
        Ok(channel) => channel,
        Err(e) => {
            if rule.kind == ForwardKind::Dynamic {
                // 已经握完手，这里要回一个失败码，否则浏览器会一直转圈
                let _ = socks5_reply(&mut socket, SOCKS5_REFUSED).await;
            }
            return Err(AppError::other(format!(
                "{}（{}）打开通道失败：{e}",
                rule.kind.label(),
                rule.describe()
            )));
        }
    };

    if rule.kind == ForwardKind::Dynamic {
        socks5_reply(&mut socket, SOCKS5_OK).await?;
    }

    let mut channel = Box::pin(channel.into_stream());
    // 任意一侧正常关闭都会走到这里，不算错误
    let _ = tokio::io::copy_bidirectional(&mut socket, &mut channel).await;
    Ok(())
}

// ---------------------------------------------------------------- SOCKS5

fn read_err(e: std::io::Error) -> AppError {
    AppError::other(format!("SOCKS5 读取失败：{e}"))
}

fn write_err(e: std::io::Error) -> AppError {
    AppError::other(format!("SOCKS5 应答失败：{e}"))
}

/// 走完 SOCKS5 握手（无认证），返回客户端要连的目标。
async fn socks5_request(socket: &mut TcpStream) -> AppResult<(String, u16)> {
    let mut head = [0u8; 2];
    socket.read_exact(&mut head).await.map_err(read_err)?;
    if head[0] != 0x05 {
        return Err("不是 SOCKS5 请求（只支持版本 5）".into());
    }

    let mut methods = vec![0u8; usize::from(head[1])];
    socket.read_exact(&mut methods).await.map_err(read_err)?;
    if !methods.contains(&0x00) {
        // 客户端只提供用户名密码等认证方式时明确拒绝，别让它干等
        let _ = socket.write_all(&[0x05, SOCKS5_NO_ACCEPTABLE]).await;
        return Err("SOCKS5 客户端要求认证，动态转发目前只支持无认证".into());
    }
    socket
        .write_all(&[0x05, SOCKS5_OK])
        .await
        .map_err(write_err)?;

    let mut req = [0u8; 4];
    socket.read_exact(&mut req).await.map_err(read_err)?;
    if req[0] != 0x05 {
        return Err("SOCKS5 请求版本不对".into());
    }
    if req[1] != 0x01 {
        let _ = socks5_reply(socket, SOCKS5_CMD_UNSUPPORTED).await;
        return Err("动态转发只支持 CONNECT 命令".into());
    }

    let host = match req[3] {
        0x01 => {
            let mut raw = [0u8; 4];
            socket.read_exact(&mut raw).await.map_err(read_err)?;
            IpAddr::from(raw).to_string()
        }
        0x03 => {
            let mut len = [0u8; 1];
            socket.read_exact(&mut len).await.map_err(read_err)?;
            let mut raw = vec![0u8; usize::from(len[0])];
            socket.read_exact(&mut raw).await.map_err(read_err)?;
            String::from_utf8(raw).map_err(|_| AppError::other("SOCKS5 域名不是合法 UTF-8"))?
        }
        0x04 => {
            let mut raw = [0u8; 16];
            socket.read_exact(&mut raw).await.map_err(read_err)?;
            IpAddr::from(raw).to_string()
        }
        _ => {
            let _ = socks5_reply(socket, SOCKS5_ATYP_UNSUPPORTED).await;
            return Err("SOCKS5 地址类型不支持".into());
        }
    };

    let mut port = [0u8; 2];
    socket.read_exact(&mut port).await.map_err(read_err)?;
    Ok((host, u16::from_be_bytes(port)))
}

/// 回复一个 IPv4 绑定的应答（端口填 0，浏览器不看）。
async fn socks5_reply(socket: &mut TcpStream, code: u8) -> AppResult<()> {
    socket
        .write_all(&[0x05, code, 0x00, 0x01, 0, 0, 0, 0, 0x00, 0x00])
        .await
        .map_err(write_err)
}

// ---------------------------------------------------------------- 错误文案

fn bind_error(bind: &str, err: &std::io::Error) -> AppError {
    use std::io::ErrorKind;
    let message = match err.kind() {
        ErrorKind::AddrInUse => format!("{bind} 已被占用：换一个端口，或先关掉占用它的程序"),
        ErrorKind::PermissionDenied => {
            format!("无权监听 {bind}：1024 以下的端口通常需要管理员权限")
        }
        ErrorKind::AddrNotAvailable => format!("{bind} 不是本机可用的地址"),
        _ => format!("监听 {bind} 失败：{err}"),
    };
    AppError::other(message)
}
