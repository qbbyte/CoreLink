//! 本地文件系统命令：拖拽上传前取文件名与大小、导出终端日志。

use crate::domain::localfs::{self, LocalEntry, LocalFileInfo};

#[tauri::command]
pub fn local_stat(paths: Vec<String>) -> Vec<LocalFileInfo> {
    localfs::stat(paths)
}

/// 列出本地目录，供 SFTP 双栏的「本机」侧浏览。
#[tauri::command]
pub fn local_list_dir(path: String) -> Result<Vec<LocalEntry>, String> {
    localfs::list_dir(&path)
}

#[tauri::command]
pub fn local_write_text(path: String, text: String) -> Result<(), String> {
    localfs::write_text(&path, &text)
}

/// 读本地文本（导入会话包）。同样只接受绝对路径。
#[tauri::command]
pub fn local_read_text(path: String) -> Result<String, String> {
    localfs::read_text(&path)
}
