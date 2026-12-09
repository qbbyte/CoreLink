//! 改名（coreLink → CoreTerm）后的一次性数据迁移。
//!
//! 只做一件事：把旧目录整体搬到新目录名下，让会话、主机密钥这些用户资产在
//! 升级后照常出现。任何一步失败就原地放弃 —— 宁可用旧目录继续跑，也不能搬一半
//! 留下残缺状态。

use std::fs;
use std::path::{Path, PathBuf};

use crate::config::{APP_DIR, APP_DIR_LEGACY};

/// 数据根目录，与 `sessions` / `known_hosts` 的拼法保持一致。
fn data_root() -> Option<PathBuf> {
    std::env::var("APPDATA")
        .ok()
        .map(PathBuf::from)
        .or_else(|| std::env::var("HOME").ok().map(PathBuf::from))
}

/// 递归复制。`rename` 跨卷或目标被占用时用得上。
fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for item in fs::read_dir(from)? {
        let item = item?;
        let target = to.join(item.file_name());
        if item.file_type()?.is_dir() {
            copy_dir(&item.path(), &target)?;
        } else {
            fs::copy(item.path(), &target)?;
        }
    }
    Ok(())
}

/// 在给定根目录下完成迁移，可重复调用。
fn migrate_dirs(root: &Path) {
    let old = root.join(APP_DIR_LEGACY);
    let new = root.join(APP_DIR);

    // 新目录已在用，或根本没有旧数据：不动
    if new.exists() || !old.exists() {
        return;
    }

    if fs::rename(&old, &new).is_ok() {
        return;
    }

    // 复制成功才删旧目录；失败就整体回滚，避免两处各留一半
    match copy_dir(&old, &new) {
        Ok(()) => {
            let _ = fs::remove_dir_all(&old);
        }
        Err(err) => {
            let _ = fs::remove_dir_all(&new);
            eprintln!("迁移数据目录失败，继续使用 {}：{err}", old.display());
        }
    }
}

/// 启动时调用一次，幂等。
pub fn run_once() {
    if let Some(root) = data_root() {
        migrate_dirs(&root);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sandbox() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("coreterm-migrate-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("建临时目录失败");
        dir
    }

    #[test]
    fn moves_legacy_dir_into_new_name() {
        let root = sandbox();
        let old = root.join(APP_DIR_LEGACY);
        fs::create_dir_all(old.join("nested")).unwrap();
        fs::write(old.join("sessions.json"), "[]").unwrap();
        fs::write(old.join("nested").join("known_hosts"), "k").unwrap();

        migrate_dirs(&root);

        let new = root.join(APP_DIR);
        assert!(new.join("sessions.json").exists(), "顶层文件应搬过去");
        assert!(new.join("nested").join("known_hosts").exists(), "子目录也要递归");
        assert!(!old.exists(), "搬完旧目录不该留下");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn keeps_new_dir_untouched_when_it_already_exists() {
        let root = sandbox();
        let old = root.join(APP_DIR_LEGACY);
        let new = root.join(APP_DIR);
        fs::create_dir_all(&old).unwrap();
        fs::create_dir_all(&new).unwrap();
        fs::write(old.join("sessions.json"), "old").unwrap();
        fs::write(new.join("sessions.json"), "new").unwrap();

        migrate_dirs(&root);

        assert_eq!(fs::read_to_string(new.join("sessions.json")).unwrap(), "new");
        assert!(old.exists(), "已有新目录时不该动旧目录");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn no_legacy_dir_is_a_noop() {
        let root = sandbox();
        migrate_dirs(&root);
        assert!(!root.join(APP_DIR).exists(), "没有旧数据就不该凭空建目录");
        let _ = fs::remove_dir_all(&root);
    }
}
