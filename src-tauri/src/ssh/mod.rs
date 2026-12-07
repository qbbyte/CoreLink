use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use russh::client::{self};
use russh::ChannelMsg;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};
use tokio::sync::mpsc;

/// 主机密钥校验回调。
/// TODO(M1): 接入 known_hosts + TOFU，指纹变更必须阻断连接（PRD F-81）。
pub struct ClientHandler;

impl client::Handler for ClientHandler {
    type Error = russh::Error;

    async fn check_server_key(
        &mut self,
        _server_public_key: &russh::keys::PublicKey,
    ) -> Result<bool, Self::Error> {
        Ok(true)
    }
}

enum Cmd {
    Data(Vec<u8>),
    Resize(u32, u32),
    Close,
}

#[derive(Default)]
pub struct SshState {
    sessions: Mutex<HashMap<String, mpsc::Sender<Cmd>>>,
}

#[derive(Deserialize)]
pub struct ConnectOpts {
    pub host: String,
    pub port: u16,
    pub user: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct ConnectResult {
    pub session_id: String,
    pub banner: String,
}

#[derive(Clone, Serialize)]
struct PtyData {
    id: String,
    data: String,
}

#[derive(Clone, Serialize)]
struct PtyExit {
    id: String,
}

/// 建立连接 → 认证 → 申请 PTY → 启动 shell，并在同一 transport 上持续泵送数据。
#[tauri::command]
pub async fn ssh_connect(
    app: AppHandle,
    state: State<'_, SshState>,
    opts: ConnectOpts,
) -> Result<ConnectResult, String> {
    if opts.host.trim().is_empty() {
        return Err("主机地址不能为空".into());
    }

    let config = Arc::new(client::Config {
        inactivity_timeout: Some(Duration::from_secs(30)),
        ..Default::default()
    });

    let mut handle = client::connect(config, (opts.host.as_str(), opts.port), ClientHandler)
        .await
        .map_err(|e| format!("连接失败：{e}"))?;

    let auth = handle
        .authenticate_password(opts.user.clone(), opts.password.clone())
        .await
        .map_err(|e| format!("认证失败：{e}"))?;

    if !auth.success() {
        return Err("认证失败：用户名或密码错误".into());
    }

    let mut channel = handle
        .channel_open_session()
        .await
        .map_err(|e| format!("打开会话通道失败：{e}"))?;

    channel
        .request_pty(true, "xterm-256color", 120, 32, 0, 0, &[])
        .await
        .map_err(|e| format!("申请 PTY 失败：{e}"))?;

    channel
        .request_shell(true)
        .await
        .map_err(|e| format!("启动 shell 失败：{e}"))?;

    let id = uuid::Uuid::new_v4().to_string();
    let (tx, mut rx) = mpsc::channel::<Cmd>(64);

    let app_handle = app.clone();
    let task_id = id.clone();

    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                msg = channel.wait() => match msg {
                    Some(ChannelMsg::Data { data }) => {
                        let _ = app_handle.emit(
                            "pty:data",
                            PtyData {
                                id: task_id.clone(),
                                data: B64.encode(&data[..]),
                            },
                        );
                    }
                    Some(ChannelMsg::ExtendedData { data, .. }) => {
                        let _ = app_handle.emit(
                            "pty:data",
                            PtyData {
                                id: task_id.clone(),
                                data: B64.encode(&data[..]),
                            },
                        );
                    }
                    Some(ChannelMsg::Eof) | Some(ChannelMsg::Close) | None => break,
                    _ => {}
                },
                cmd = rx.recv() => match cmd {
                    Some(Cmd::Data(bytes)) => {
                        if channel.data(&bytes[..]).await.is_err() {
                            break;
                        }
                    }
                    Some(Cmd::Resize(cols, rows)) => {
                        let _ = channel.window_change(cols, rows, 0, 0).await;
                    }
                    Some(Cmd::Close) | None => break,
                },
            }
        }

        let _ = channel.close().await;
        let _ = app_handle.emit("pty:exit", PtyExit { id: task_id });
    });

    state
        .sessions
        .lock()
        .map_err(|_| "会话表锁定失败".to_string())?
        .insert(id.clone(), tx);

    Ok(ConnectResult {
        session_id: id,
        banner: format!("{}@{}:{}", opts.user, opts.host, opts.port),
    })
}

#[tauri::command]
pub async fn pty_input(
    state: State<'_, SshState>,
    id: String,
    data: String,
) -> Result<(), String> {
    let tx = state
        .sessions
        .lock()
        .map_err(|_| "会话表锁定失败".to_string())?
        .get(&id)
        .cloned();

    match tx {
        Some(tx) => tx
            .send(Cmd::Data(data.into_bytes()))
            .await
            .map_err(|_| "会话已关闭".to_string()),
        None => Err("会话不存在".into()),
    }
}

#[tauri::command]
pub async fn pty_resize(
    state: State<'_, SshState>,
    id: String,
    cols: u32,
    rows: u32,
) -> Result<(), String> {
    let tx = state
        .sessions
        .lock()
        .map_err(|_| "会话表锁定失败".to_string())?
        .get(&id)
        .cloned();

    if let Some(tx) = tx {
        let _ = tx.send(Cmd::Resize(cols.max(1), rows.max(1))).await;
    }
    Ok(())
}

#[tauri::command]
pub async fn ssh_disconnect(state: State<'_, SshState>, id: String) -> Result<(), String> {
    let tx = state
        .sessions
        .lock()
        .map_err(|_| "会话表锁定失败".to_string())?
        .remove(&id);

    if let Some(tx) = tx {
        let _ = tx.send(Cmd::Close).await;
    }
    Ok(())
}
