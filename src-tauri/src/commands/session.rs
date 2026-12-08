//! 会话配置的读写命令。

use crate::error::AppResult;
use crate::domain::sessions::{self, SessionMeta};

/// 读取全部会话。
#[tauri::command]
pub fn sessions_list() -> AppResult<Vec<SessionMeta>> {
    sessions::list()
}

/// 新增或更新会话，返回写入后的完整列表。
#[tauri::command]
pub fn session_upsert(meta: SessionMeta) -> AppResult<Vec<SessionMeta>> {
    sessions::upsert(meta)
}

/// 删除会话，返回剩余列表。
#[tauri::command]
pub fn session_delete(id: String) -> AppResult<Vec<SessionMeta>> {
    sessions::delete(&id)
}

/// 会话文件路径，设置面板里展示给用户。
#[tauri::command]
pub fn sessions_path() -> String {
    sessions::file_path_string()
}
