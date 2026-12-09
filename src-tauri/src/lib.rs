mod adapters;
mod commands;
mod config;
mod domain;
mod error;
mod events;

use domain::ssh::SshState;

/// 启动应用：注册插件、托管连接状态、挂上全部命令。
///
/// # Panics
///
/// 上下文初始化失败（`tauri.conf.json` 或图标资源缺失）或事件循环异常退出时 panic，
/// 属于不可恢复错误。
pub fn run() {
    // 改名后首次启动把旧数据目录搬过来，必须在任何读配置的路径之前完成
    domain::migrate::run_once();

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .manage(SshState::default())
        .invoke_handler(tauri::generate_handler![
            commands::ssh::ssh_connect,
            commands::ssh::pty_input,
            commands::ssh::pty_resize,
            commands::ssh::ssh_disconnect,
            commands::forward::forward_start,
            commands::forward::forward_stop,
            commands::forward::forward_list,
            commands::sysmon::sysmon_snapshot,
            commands::ports::port_list,
            commands::host::known_hosts_path,
            commands::host::forget_host,
            commands::sftp::sftp_status,
            commands::sftp::sftp_list,
            commands::sftp::sftp_mkdir,
            commands::sftp::sftp_rename,
            commands::sftp::sftp_remove,
            commands::sftp::sftp_read_text,
            commands::sftp::sftp_check_conflict,
            commands::sftp::sftp_upload,
            commands::sftp::sftp_download,
            commands::sftp::transfer_cancel,
            commands::session::sessions_list,
            commands::session::session_upsert,
            commands::session::session_delete,
            commands::session::sessions_path,
            commands::credential::cred_save,
            commands::credential::cred_get,
            commands::credential::cred_delete,
            commands::local_fs::local_stat,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CoreTerm");
}
