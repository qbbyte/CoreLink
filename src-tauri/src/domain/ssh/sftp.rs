//! SFTP 子系统：与终端复用同一条 SSH 连接（同一次认证、同一个 transport），
//! 只是在这条连接上再开一个 subsystem 通道。

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use russh::client::Handle;
use russh_sftp::client::SftpSession;
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use super::ClientHandler;
use super::SshState;
use crate::config::{TRANSFER_CHUNK, TRANSFER_TICK};
use crate::error::{AppError, AppResult};
use crate::events::{EventSink, TransferProgress};

/// 每个会话的 SFTP 通道状态，连接时即确定
#[derive(Clone)]
pub enum Slot {
    Ready { session: Arc<SftpSession>, cwd: String },
    Failed { message: String },
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SftpStatus {
    ready: bool,
    cwd: String,
    error: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RemoteEntry {
    name: String,
    path: String,
    dir: bool,
    link: bool,
    size: u64,
    /// unix 秒；0 表示服务端没有返回修改时间
    mtime: u64,
    /// rwxr-xr-x 形式的权限串
    perm: String,
}

struct Transfer {
    cancel: Arc<AtomicBool>,
}

fn transfers() -> &'static Mutex<HashMap<String, Transfer>> {
    static T: OnceLock<Mutex<HashMap<String, Transfer>>> = OnceLock::new();
    T.get_or_init(|| Mutex::new(HashMap::new()))
}

fn perm_string(mode: Option<u32>, is_dir: bool) -> String {
    let Some(m) = mode else {
        return if is_dir { "drwxr-xr-x" } else { "-rw-r--r--" }.to_string();
    };
    let bits = m & 0o777;
    let mut s = String::with_capacity(10);
    s.push(if is_dir { 'd' } else { '-' });
    for (i, ch) in [('r', 0o400), ('w', 0o200), ('x', 0o100)].iter().enumerate() {
        let _ = i;
        s.push(if bits & ch.1 != 0 { ch.0 } else { '-' });
    }
    for ch in [('r', 0o40), ('w', 0o20), ('x', 0o10)] {
        s.push(if bits & ch.1 != 0 { ch.0 } else { '-' });
    }
    for ch in [('r', 0o4), ('w', 0o2), ('x', 0o1)] {
        s.push(if bits & ch.1 != 0 { ch.0 } else { '-' });
    }
    s
}

fn join_remote(dir: &str, name: &str) -> String {
    let d = dir.trim_end_matches('/');
    if d.is_empty() {
        format!("/{name}")
    } else {
        format!("{d}/{name}")
    }
}

fn base_name(p: &str) -> String {
    p.rsplit(['/', '\\'])
        .find(|s| !s.is_empty())
        .unwrap_or(p)
        .to_string()
}

async fn session_of(state: &SshState, id: &str) -> AppResult<Arc<SftpSession>> {
    match state.slot_of(id) {
        Some(Slot::Ready { session, .. }) => Ok(session),
        Some(Slot::Failed { message }) => Err(message.into()),
        None => Err("SFTP 通道未打开".into()),
    }
}

// ---------------------------------------------------------------- 通道

/// 连接建立时调用：在同一条 SSH 连接上打开 sftp subsystem 通道。
pub(crate) async fn open(handle: &Handle<ClientHandler>) -> AppResult<(SftpSession, String)> {
    let chan = handle
        .channel_open_session()
        .await
        .map_err(|e| format!("打开 SFTP 通道失败：{e}"))?;

    chan.request_subsystem(true, "sftp")
        .await
        .map_err(|e| format!("申请 sftp 子系统失败（服务器可能未启用 SFTP）：{e}"))?;

    let sftp = SftpSession::new(chan.into_stream())
        .await
        .map_err(|e| format!("SFTP 握手失败：{e}"))?;

    let cwd = sftp
        .canonicalize(".")
        .await
        .map_err(|e| format!("获取远端主目录失败：{e}"))?
        .to_string();

    Ok((sftp, cwd))
}

pub(crate) fn status(state: &SshState, id: &str) -> SftpStatus {
    match state.slot_of(id) {
        Some(Slot::Ready { cwd, .. }) => SftpStatus {
            ready: true,
            cwd,
            error: None,
        },
        Some(Slot::Failed { message }) => SftpStatus {
            ready: false,
            cwd: String::new(),
            error: Some(message),
        },
        None => SftpStatus {
            ready: false,
            cwd: String::new(),
            error: Some("会话未连接".into()),
        },
    }
}

pub(crate) async fn list(
    state: &SshState,
    id: &str,
    path: String,
) -> AppResult<Vec<RemoteEntry>> {
    let sftp = session_of(state, id).await?;
    let target = if path.trim().is_empty() { ".".to_string() } else { path };

    let rd = sftp
        .read_dir(target.clone())
        .await
        .map_err(|e| format!("读取目录失败：{e}"))?;

    let mut out: Vec<RemoteEntry> = rd
        .filter_map(|e| {
            let name = e.file_name().to_string();
            if name == "." || name == ".." {
                return None;
            }
            let meta = e.metadata();
            let ft = meta.file_type();
            let dir = ft.is_dir();
            Some(RemoteEntry {
                path: join_remote(&target, &name),
                name,
                dir,
                link: ft.is_symlink(),
                size: meta.size.unwrap_or(0),
                mtime: meta.mtime.map(|m| m as u64).unwrap_or(0),
                perm: perm_string(meta.permissions, dir),
            })
        })
        .collect();

    // 目录优先，再按名称不区分大小写
    out.sort_by(|a, b| {
        b.dir
            .cmp(&a.dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

pub(crate) async fn mkdir(state: &SshState, id: &str, path: String) -> AppResult<()> {
    let sftp = session_of(state, id).await?;
    sftp.create_dir(path)
        .await
        .map_err(|e| AppError::other(format!("新建目录失败：{e}")))
}

pub(crate) async fn rename(
    state: &SshState,
    id: &str,
    from: String,
    to: String,
) -> AppResult<()> {
    let sftp = session_of(state, id).await?;
    sftp.rename(from, to)
        .await
        .map_err(|e| AppError::other(format!("重命名失败：{e}")))
}

pub(crate) async fn remove(
    state: &SshState,
    id: &str,
    path: String,
    dir: bool,
) -> AppResult<()> {
    let sftp = session_of(state, id).await?;
    if dir {
        sftp.remove_dir(path)
            .await
            .map_err(|e| AppError::other(format!("删除目录失败（非空目录不会递归删除）：{e}")))
    } else {
        sftp.remove_file(path)
            .await
            .map_err(|e| AppError::other(format!("删除文件失败：{e}")))
    }
}

// ---------------------------------------------------------------- 传输

fn register(tid: &str) -> Arc<AtomicBool> {
    let flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut m) = transfers().lock() {
        m.insert(tid.to_string(), Transfer { cancel: flag.clone() });
    }
    flag
}

fn finish(tid: &str) {
    if let Ok(mut m) = transfers().lock() {
        m.remove(tid);
    }
}

pub(crate) fn cancel(tid: &str) -> AppResult<()> {
    if let Ok(m) = transfers().lock() {
        if let Some(t) = m.get(tid) {
            t.cancel.store(true, Ordering::Relaxed);
            return Ok(());
        }
    }
    Err("任务不存在".into())
}

/// 上传前探测远端是否已有同名条目，避免静默覆盖。
pub(crate) async fn check_conflict(
    state: &SshState,
    id: &str,
    local_paths: Vec<String>,
    remote_dir: String,
) -> AppResult<Vec<String>> {
    let sftp = session_of(state, id).await?;
    let mut hit = Vec::new();
    for local in local_paths {
        let name = base_name(&local);
        let remote = join_remote(&remote_dir, &name);
        if matches!(sftp.try_exists(remote.as_str()).await, Ok(true)) {
            hit.push(name);
        }
    }
    Ok(hit)
}

/// 上传本地文件到远端目录（同一批串行，单个任务一个进度条）。
pub(crate) async fn upload(
    sink: Arc<dyn EventSink>,
    state: &SshState,
    id: &str,
    local_paths: Vec<String>,
    remote_dir: String,
) -> AppResult<Vec<String>> {
    let sftp = session_of(state, id).await?;
    let mut tids = Vec::new();

    for local in local_paths {
        let tid = uuid::Uuid::new_v4().to_string();
        let cancel = register(&tid);
        tids.push(tid.clone());

        let sftp = sftp.clone();
        let sink = sink.clone();
        let remote_dir = remote_dir.clone();
        let name = base_name(&local);

        tokio::spawn(async move {
            let path = PathBuf::from(&local);
            let total = tokio::fs::metadata(&path).await.map(|m| m.len()).unwrap_or(0);
            let remote = join_remote(&remote_dir, &name);

            let base = TransferProgress {
                tid: tid.clone(),
                name: name.clone(),
                dir: "up".into(),
                target: remote.clone(),
                size: total,
                transferred: 0,
                status: "running".into(),
                error: None,
            };
            sink.transfer(base.clone());

            let result: AppResult<()> = async {
                let mut src = tokio::fs::File::open(&path)
                    .await
                    .map_err(|e| format!("打开本地文件失败：{e}"))?;
                let mut dst = sftp
                    .create(remote.as_str())
                    .await
                    .map_err(|e| format!("创建远端文件失败：{e}"))?;

                let mut buf = vec![0u8; TRANSFER_CHUNK];
                let mut done: u64 = 0;
                let mut last = Instant::now();
                loop {
                    if cancel.load(Ordering::Relaxed) {
                        return Err("已取消".into());
                    }
                    let n = src
                        .read(&mut buf)
                        .await
                        .map_err(|e| format!("读取本地文件失败：{e}"))?;
                    if n == 0 {
                        break;
                    }
                    dst.write_all(&buf[..n])
                        .await
                        .map_err(|e| format!("写入远端失败：{e}"))?;
                    done += n as u64;
                    if last.elapsed() >= TRANSFER_TICK {
                        last = Instant::now();
                        sink.transfer(
                            TransferProgress {
                                transferred: done,
                                ..base.clone()
                            },
                        );
                    }
                }
                dst.shutdown()
                    .await
                    .map_err(|e| format!("关闭远端文件失败：{e}"))?;
                Ok(())
            }
            .await;

            match result {
                Ok(()) => sink.transfer(
                    TransferProgress {
                        transferred: total,
                        status: "done".into(),
                        ..base
                    },
                ),
                Err(e) => sink.transfer(
                    TransferProgress {
                        status: "failed".into(),
                        error: Some(e.to_string()),
                        ..base
                    },
                ),
            }
            finish(&tid);
        });
    }

    Ok(tids)
}

/// 下载远端文件到本地目录。
pub(crate) async fn download(
    sink: Arc<dyn EventSink>,
    state: &SshState,
    id: &str,
    remote_paths: Vec<String>,
    local_dir: String,
) -> AppResult<Vec<String>> {
    let sftp = session_of(state, id).await?;
    let mut tids = Vec::new();

    for remote in remote_paths {
        let tid = uuid::Uuid::new_v4().to_string();
        let cancel = register(&tid);
        tids.push(tid.clone());

        let sftp = sftp.clone();
        let sink = sink.clone();
        let local_dir = local_dir.clone();
        let name = base_name(&remote);

        tokio::spawn(async move {
            let target = PathBuf::from(&local_dir).join(&name);

            let size = match sftp.metadata(remote.as_str()).await {
                Ok(m) => m.size.unwrap_or(0),
                Err(_) => 0,
            };

            let base = TransferProgress {
                tid: tid.clone(),
                name: name.clone(),
                dir: "down".into(),
                target: target.display().to_string(),
                size,
                transferred: 0,
                status: "running".into(),
                error: None,
            };
            sink.transfer(base.clone());

            let result: AppResult<()> = async {
                let mut src = sftp
                    .open(remote.as_str())
                    .await
                    .map_err(|e| format!("打开远端文件失败：{e}"))?;
                let mut dst = tokio::fs::File::create(&target)
                    .await
                    .map_err(|e| format!("创建本地文件失败：{e}"))?;

                let mut buf = vec![0u8; TRANSFER_CHUNK];
                let mut done: u64 = 0;
                let mut last = Instant::now();
                loop {
                    if cancel.load(Ordering::Relaxed) {
                        return Err("已取消".into());
                    }
                    let n = src
                        .read(&mut buf)
                        .await
                        .map_err(|e| format!("读取远端失败：{e}"))?;
                    if n == 0 {
                        break;
                    }
                    dst.write_all(&buf[..n])
                        .await
                        .map_err(|e| format!("写入本地失败：{e}"))?;
                    done += n as u64;
                    if last.elapsed() >= TRANSFER_TICK {
                        last = Instant::now();
                        sink.transfer(
                            TransferProgress {
                                transferred: done,
                                ..base.clone()
                            },
                        );
                    }
                }
                dst.flush().await.ok();
                Ok(())
            }
            .await;

            match result {
                Ok(()) => sink.transfer(
                    TransferProgress {
                        transferred: size,
                        status: "done".into(),
                        ..base
                    },
                ),
                Err(e) => sink.transfer(
                    TransferProgress {
                        status: "failed".into(),
                        error: Some(e.to_string()),
                        ..base
                    },
                ),
            }
            finish(&tid);
        });
    }

    Ok(tids)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perm_string_formats_unix_mode() {
        assert_eq!(perm_string(Some(0o755), true), "drwxr-xr-x");
        assert_eq!(perm_string(Some(0o644), false), "-rw-r--r--");
        assert_eq!(perm_string(None, true), "drwxr-xr-x");
    }

    #[test]
    fn join_remote_handles_trailing_slash() {
        assert_eq!(join_remote("/root", "a.txt"), "/root/a.txt");
        assert_eq!(join_remote("/root/", "a.txt"), "/root/a.txt");
        assert_eq!(join_remote("", "a.txt"), "/a.txt");
    }

    #[test]
    fn base_name_takes_last_segment() {
        assert_eq!(base_name("/var/log/syslog"), "syslog");
        assert_eq!(base_name("C:\\Users\\qb\\a.txt"), "a.txt");
    }
}