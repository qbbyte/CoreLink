//! 端口占用命令：列出远端正在监听的端口。

use tauri::State;

use crate::domain::ports::{self, PortList};
use crate::domain::ssh::SshState;
use crate::error::AppResult;

/// 扫一次监听端口。`ss` 优先，退回 `netstat`，两者都没有时在返回体里说明原因。
#[tauri::command]
pub async fn port_list(state: State<'_, SshState>, id: String) -> AppResult<PortList> {
    ports::list(state.inner(), &id).await
}
