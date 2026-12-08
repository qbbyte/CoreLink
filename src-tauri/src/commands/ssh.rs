//! SSH 连接与终端相关命令。

use tauri::{AppHandle, State};

use crate::adapters::tauri_sink::sink_of;
use crate::error::AppResult;
use crate::domain::ssh::{self, ConnectOpts, ConnectResult, SshState};

/// 建立连接：返回会话 id、banner 与主机指纹；主机密钥未知/变更时返回结构化错误。
#[tauri::command]
pub async fn ssh_connect(
    app: AppHandle,
    state: State<'_, SshState>,
    opts: ConnectOpts,
) -> AppResult<ConnectResult> {
    ssh::connect(sink_of(&app), state.inner(), opts).await
}

/// 把键盘输入写进 PTY。
#[tauri::command]
pub async fn pty_input(
    state: State<'_, SshState>,
    id: String,
    data: String,
) -> AppResult<()> {
    ssh::write_input(state.inner(), &id, data).await
}

/// 终端尺寸变化。
#[tauri::command]
pub async fn pty_resize(
    state: State<'_, SshState>,
    id: String,
    cols: u32,
    rows: u32,
) -> AppResult<()> {
    ssh::resize(state.inner(), &id, cols, rows).await
}

/// 主动断开并清理会话与 SFTP 通道。
#[tauri::command]
pub async fn ssh_disconnect(state: State<'_, SshState>, id: String) -> AppResult<()> {
    ssh::disconnect(state.inner(), &id).await
}
