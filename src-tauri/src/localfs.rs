use serde::Serialize;
use std::path::Path;

/// 拖入文件的本地信息：拖拽事件只给路径，大小和目录标记要在主进程问文件系统
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalFileInfo {
    pub path: String,
    pub name: String,
    pub size: u64,
    pub dir: bool,
    pub exists: bool,
}

#[tauri::command]
pub fn local_stat(paths: Vec<String>) -> Vec<LocalFileInfo> {
    paths
        .into_iter()
        .map(|p| {
            let path = Path::new(&p);
            let md = std::fs::metadata(path).ok();
            let name = path
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_else(|| p.clone());
            LocalFileInfo {
                name,
                size: md.as_ref().map(|m| m.len()).unwrap_or(0),
                dir: md.as_ref().map(|m| m.is_dir()).unwrap_or(false),
                exists: md.is_some(),
                path: p,
            }
        })
        .collect()
}
