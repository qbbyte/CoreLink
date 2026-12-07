mod ssh;

use ssh::SshState;

pub fn run() {
    tauri::Builder::default()
        .manage(SshState::default())
        .invoke_handler(tauri::generate_handler![
            ssh::ssh_connect,
            ssh::pty_input,
            ssh::pty_resize,
            ssh::ssh_disconnect,
            ssh::known_hosts_path,
            ssh::forget_host,
        ])
        .run(tauri::generate_context!())
        .expect("error while running coreLink");
}
