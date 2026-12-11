//! 多机批量执行：一次连接一台，跑完即断。
//!
//! 并发在**前端**控制（一批几十台时，浏览器那边更容易做限流、逐台落结果），
//! 这里只负责"给定一台主机 + 一条命令，把输出拿回来"这一件事。

use tauri::State;

use crate::domain::ssh::{self, ConnectOpts, ExecOutput, SshState};
use crate::error::AppResult;

/// 在指定主机上跑一条命令，返回 stdout / stderr / 退出码。
///
/// 不开终端、不进会话表，连接用完就关；主机密钥未知或变更时返回结构化错误，
/// 由前端提示"先在终端里连一次确认指纹"。
#[tauri::command]
pub async fn batch_exec(
    state: State<'_, SshState>,
    opts: ConnectOpts,
    command: String,
    timeout_secs: u64,
) -> AppResult<ExecOutput> {
    if command.trim().is_empty() {
        return Err(crate::error::AppError::other("命令不能为空"));
    }
    let deadline = std::time::Duration::from_secs(timeout_secs.clamp(5, 600));
    ssh::exec_once(state.inner(), &opts, &command, deadline).await
}
