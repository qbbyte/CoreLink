//! SFTP 目录与传输相关命令。

use tauri::{AppHandle, State};

use crate::adapters::tauri_sink::sink_of;
use crate::error::AppResult;
use crate::domain::ssh::sftp::{self, RemoteEntry, SftpStatus};
use crate::domain::ssh::SshState;

#[tauri::command]
pub fn sftp_status(state: State<'_, SshState>, id: String) -> SftpStatus {
    sftp::status(state.inner(), &id)
}

#[tauri::command]
pub async fn sftp_list(
    state: State<'_, SshState>,
    id: String,
    path: String,
) -> AppResult<Vec<RemoteEntry>> {
    sftp::list(state.inner(), &id, path).await
}

#[tauri::command]
pub async fn sftp_mkdir(
    state: State<'_, SshState>,
    id: String,
    path: String,
) -> AppResult<()> {
    sftp::mkdir(state.inner(), &id, path).await
}

#[tauri::command]
pub async fn sftp_rename(
    state: State<'_, SshState>,
    id: String,
    from: String,
    to: String,
) -> AppResult<()> {
    sftp::rename(state.inner(), &id, from, to).await
}

#[tauri::command]
pub async fn sftp_remove(
    state: State<'_, SshState>,
    id: String,
    path: String,
    dir: bool,
) -> AppResult<()> {
    sftp::remove(state.inner(), &id, path, dir).await
}

/// 上传前探测同名文件，返回会被覆盖的文件名列表。
#[tauri::command]
pub async fn sftp_check_conflict(
    state: State<'_, SshState>,
    id: String,
    local_paths: Vec<String>,
    remote_dir: String,
) -> AppResult<Vec<String>> {
    sftp::check_conflict(state.inner(), &id, local_paths, remote_dir).await
}

/// 上传本地文件到远端目录，返回本批任务 id。
#[tauri::command]
pub async fn sftp_upload(
    app: AppHandle,
    state: State<'_, SshState>,
    id: String,
    local_paths: Vec<String>,
    remote_dir: String,
) -> AppResult<Vec<String>> {
    sftp::upload(sink_of(&app), state.inner(), &id, local_paths, remote_dir).await
}

/// 下载远端文件到本地目录，返回本批任务 id。
#[tauri::command]
pub async fn sftp_download(
    app: AppHandle,
    state: State<'_, SshState>,
    id: String,
    remote_paths: Vec<String>,
    local_dir: String,
) -> AppResult<Vec<String>> {
    sftp::download(sink_of(&app), state.inner(), &id, remote_paths, local_dir).await
}

#[tauri::command]
pub fn transfer_cancel(tid: String) -> AppResult<()> {
    sftp::cancel(&tid)
}
