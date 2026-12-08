//! 本地文件系统查询命令（拖拽上传时取真实文件名与大小）。

use crate::domain::localfs::{self, LocalFileInfo};

#[tauri::command]
pub fn local_stat(paths: Vec<String>) -> Vec<LocalFileInfo> {
    localfs::stat(paths)
}
