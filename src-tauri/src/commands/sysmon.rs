//! 资源监控命令：按需采一次远端指标。

use tauri::State;

use crate::domain::ssh::SshState;
use crate::domain::sysmon::{self, SysStats};
use crate::error::AppResult;

/// 采一次样。前端在资源面板打开期间每 2 秒调一次，面板关闭即停。
#[tauri::command]
pub async fn sysmon_snapshot(state: State<'_, SshState>, id: String) -> AppResult<SysStats> {
    sysmon::snapshot(state.inner(), &id).await
}
