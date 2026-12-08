use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::config::{APP_DIR, KNOWN_HOSTS_FILE};

/// 默认落到 %APPDATA%\coreLink\known_hosts（Linux/macOS 落 ~/coreLink/known_hosts）。
pub fn default_path() -> PathBuf {
    let base = std::env::var("APPDATA")
        .ok()
        .map(PathBuf::from)
        .or_else(|| std::env::var("HOME").ok().map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from("."));
    base.join(APP_DIR).join(KNOWN_HOSTS_FILE)
}

/// OpenSSH 的主机标识规则：22 端口省略，其他端口写 [host]:port。
pub fn host_key(host: &str, port: u16) -> String {
    if port == 22 {
        host.to_string()
    } else {
        format!("[{host}]:{port}")
    }
}

/// 返回该主机已保存的公钥（OpenSSH 一行格式：算法 + base64）。
pub fn lookup(path: &Path, hostkey: &str) -> Option<String> {
    let text = fs::read_to_string(path).ok()?;
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let mut parts = line.split_whitespace();
        let host = match parts.next() {
            Some(h) => h,
            None => continue,
        };
        if host != hostkey {
            continue;
        }
        let rest: Vec<&str> = parts.collect();
        if rest.len() >= 2 {
            return Some(rest.join(" "));
        }
    }
    None
}

pub fn append(path: &Path, hostkey: &str, openssh_pubkey: &str) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut f = fs::OpenOptions::new().create(true).append(true).open(path)?;
    writeln!(f, "{} {}", hostkey, openssh_pubkey)?;
    Ok(())
}

/// 删除某主机的记录（用于用户手动信任新指纹前清理旧记录）。
pub fn remove(path: &Path, hostkey: &str) -> std::io::Result<()> {
    let text = match fs::read_to_string(path) {
        Ok(t) => t,
        Err(_) => return Ok(()),
    };
    let kept: Vec<&str> = text
        .lines()
        .filter(|l| {
            l.split_whitespace()
                .next()
                .map(|h| h != hostkey)
                .unwrap_or(true)
        })
        .collect();
    let mut out = kept.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    fs::write(path, out)
}
