mod commands;
mod config;
mod creds;
mod error;
mod events;
mod localfs;
mod sessions;
mod ssh;

use ssh::SshState;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(SshState::default())
        .invoke_handler(tauri::generate_handler![
            commands::ssh::ssh_connect,
            commands::ssh::pty_input,
            commands::ssh::pty_resize,
            commands::ssh::ssh_disconnect,
            commands::host::known_hosts_path,
            commands::host::forget_host,
            commands::sftp::sftp_status,
            commands::sftp::sftp_list,
            commands::sftp::sftp_mkdir,
            commands::sftp::sftp_rename,
            commands::sftp::sftp_remove,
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
        .expect("error while running coreLink");
}
