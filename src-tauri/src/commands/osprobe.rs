//! 系统识别命令：连上之后调一次，结果由前端写回会话，下次不连也能显示系统图标。

use tauri::State;

use crate::domain::osprobe::{self, OsInfo};
use crate::domain::ssh::SshState;
use crate::error::AppResult;

#[tauri::command]
pub async fn os_probe(state: State<'_, SshState>, id: String) -> AppResult<OsInfo> {
    osprobe::probe(state.inner(), &id).await
}
