//! 密码托管：写入操作系统凭据库（Windows Credential Manager / macOS Keychain /
//! Linux Secret Service），由系统按当前登录用户加密，不落在应用自己的文件里。

use keyring::Entry;
use serde::Serialize;

const SERVICE: &str = "coreLink";

fn entry(host: &str, port: u16, user: &str) -> Result<Entry, String> {
    let account = format!("{user}@{host}:{port}");
    Entry::new(SERVICE, &account).map_err(|e| format!("打开凭据库失败：{e}"))
}

#[tauri::command]
pub fn cred_save(
    host: String,
    port: u16,
    user: String,
    password: String,
) -> Result<(), String> {
    if password.is_empty() {
        return Err("密码为空".into());
    }
    entry(&host, port, &user)?
        .set_password(&password)
        .map_err(|e| format!("保存到系统凭据库失败：{e}"))
}

/// 取不到（没保存过）时返回空字符串而不是报错，前端据此回退到手输。
#[derive(Serialize)]
pub struct CredResult {
    pub password: String,
    pub found: bool,
}

#[tauri::command]
pub fn cred_get(host: String, port: u16, user: String) -> CredResult {
    match entry(&host, port, &user).and_then(|e| {
        e.get_password()
            .map_err(|err| format!("读取凭据失败：{err}"))
    }) {
        Ok(password) => CredResult {
            password,
            found: true,
        },
        Err(_) => CredResult {
            password: String::new(),
            found: false,
        },
    }
}

#[tauri::command]
pub fn cred_delete(host: String, port: u16, user: String) -> Result<(), String> {
    let e = entry(&host, port, &user)?;
    match e.delete_credential() {
        Ok(()) => Ok(()),
        // 本来就没有，不算失败
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(format!("删除凭据失败：{err}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credential_roundtrip() {
        let (h, p, u) = ("corelink-test.local", 2222, "tester");
        // 先清干净，避免上次残留干扰
        let _ = cred_delete(h.into(), p, u.into());

        cred_save(h.into(), p, u.into(), "s3cret!".into()).expect("写入系统凭据库失败");

        let got = cred_get(h.into(), p, u.into());
        assert!(got.found, "写入后应能读到");
        assert_eq!(got.password, "s3cret!");

        cred_delete(h.into(), p, u.into()).expect("删除失败");
        let gone = cred_get(h.into(), p, u.into());
        assert!(!gone.found, "删除后不应再读到");
    }
}
