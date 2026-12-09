//! 密码托管：写入操作系统凭据库（Windows Credential Manager / macOS Keychain /
//! Linux Secret Service），由系统按当前登录用户加密，不落在应用自己的文件里。

use keyring::Entry;
use serde::Serialize;

use crate::config::{CRED_SERVICE, CRED_SERVICE_LEGACY};
use crate::error::{AppError, AppResult};

fn entry_as(service: &str, host: &str, port: u16, user: &str) -> AppResult<Entry> {
    let account = format!("{user}@{host}:{port}");
    Entry::new(service, &account).map_err(|e| AppError::other(format!("打开凭据库失败：{e}")))
}

fn entry(host: &str, port: u16, user: &str) -> AppResult<Entry> {
    entry_as(CRED_SERVICE, host, port, user)
}

/// 按指定服务名取密码，取不到（没存过或服务名不对）返回 `None`。
fn read(service: &str, host: &str, port: u16, user: &str) -> Option<String> {
    entry_as(service, host, port, user)
        .ok()?
        .get_password()
        .ok()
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
///
/// 改名（coreLink → CoreTerm）后服务名变了，旧条目还挂在旧服务名下：新名读不到
/// 就回落到旧名，读到了顺手按新名重存一份，之后走快路径。
pub(crate) fn get(host: &str, port: u16, user: &str) -> CredResult {
    if let Some(password) = read(CRED_SERVICE, host, port, user) {
        return CredResult {
            password,
            found: true,
        };
    }

    if let Some(password) = read(CRED_SERVICE_LEGACY, host, port, user) {
        let _ = save(host, port, user, &password);
        return CredResult {
            password,
            found: true,
        };
    }

    CredResult {
        password: String::new(),
        found: false,
    }
}

/// 删除密码；本来就不存在不算失败。新旧服务名一起清，避免旧条目残留。
pub(crate) fn delete(host: &str, port: u16, user: &str) -> AppResult<()> {
    for service in [CRED_SERVICE, CRED_SERVICE_LEGACY] {
        let Ok(e) = entry_as(service, host, port, user) else {
            continue;
        };
        match e.delete_credential() {
            // 本来就没有，不算失败
            Ok(()) | Err(keyring::Error::NoEntry) => {}
            Err(err) => return Err(AppError::other(format!("删除凭据失败：{err}"))),
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn credential_roundtrip() {
        let (h, p, u) = ("coreterm-test.local", 2222, "tester");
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
