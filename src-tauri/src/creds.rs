//! 密码托管：写入操作系统凭据库（Windows Credential Manager / macOS Keychain /
//! Linux Secret Service），由系统按当前登录用户加密，不落在应用自己的文件里。

use keyring::Entry;
use serde::Serialize;

use crate::config::CRED_SERVICE;
use crate::error::{AppError, AppResult};

fn entry(host: &str, port: u16, user: &str) -> AppResult<Entry> {
    let account = format!("{user}@{host}:{port}");
    Entry::new(CRED_SERVICE, &account).map_err(|e| AppError::other(format!("打开凭据库失败：{e}")))
}

/// 写入系统凭据库。
pub(crate) fn save(host: &str, port: u16, user: &str, password: &str) -> AppResult<()> {
    if password.is_empty() {
        return Err("密码为空".into());
    }
    entry(host, port, user)?
        .set_password(password)
        .map_err(|e| AppError::other(format!("保存到系统凭据库失败：{e}")))
}

/// 取不到（没保存过）时返回空字符串而不是报错，前端据此回退到手输。
#[derive(Serialize)]
pub struct CredResult {
    pub password: String,
    pub found: bool,
}

/// 读取密码；未保存时 `found = false`。
pub(crate) fn get(host: &str, port: u16, user: &str) -> CredResult {
    match entry(host, port, user).and_then(|e| {
        e.get_password()
            .map_err(|err| AppError::other(format!("读取凭据失败：{err}")))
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

/// 删除密码；本来就不存在不算失败。
pub(crate) fn delete(host: &str, port: u16, user: &str) -> AppResult<()> {
    let e = entry(host, port, user)?;
    match e.delete_credential() {
        Ok(()) => Ok(()),
        // 本来就没有，不算失败
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(AppError::other(format!("删除凭据失败：{err}"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credential_roundtrip() {
        let (h, p, u) = ("corelink-test.local", 2222, "tester");
        // 先清干净，避免上次残留干扰
        let _ = delete(h, p, u);

        save(h, p, u, "s3cret!").expect("写入系统凭据库失败");

        let got = get(h, p, u);
        assert!(got.found, "写入后应能读到");
        assert_eq!(got.password, "s3cret!");

        delete(h, p, u).expect("删除失败");
        let gone = get(h, p, u);
        assert!(!gone.found, "删除后不应再读到");
    }
}
