mod creds;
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
            ssh::ssh_connect,
            ssh::pty_input,
            ssh::pty_resize,
            ssh::ssh_disconnect,
            ssh::known_hosts_path,
            ssh::forget_host,
            ssh::sftp::sftp_status,
            ssh::sftp::sftp_list,
            ssh::sftp::sftp_mkdir,
            ssh::sftp::sftp_rename,
            ssh::sftp::sftp_remove,
            ssh::sftp::sftp_check_conflict,
            ssh::sftp::sftp_upload,
            ssh::sftp::sftp_download,
            ssh::sftp::transfer_cancel,
            sessions::sessions_list,
            sessions::session_upsert,
            sessions::session_delete,
            sessions::sessions_path,
            creds::cred_save,
            creds::cred_get,
            creds::cred_delete,
            localfs::local_stat,
        ])
        .run(tauri::generate_context!())
        .expect("error while running coreLink");
}
