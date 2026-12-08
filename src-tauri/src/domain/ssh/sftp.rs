//! SFTP 子系统：与终端复用同一条 SSH 连接（同一次认证、同一个 transport），
//! 只是在这条连接上再开一个 subsystem 通道。

use std::collections::HashMap;
use std::io::SeekFrom;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use encoding_rs::Encoding;
use russh::client::Handle;
use russh_sftp::client::SftpSession;
use serde::Serialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};

use super::ClientHandler;
use super::SshState;
use crate::config::{PREVIEW_CHUNK_BYTES, PREVIEW_SNIFF_BYTES, TRANSFER_CHUNK, TRANSFER_TICK};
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

/// 文本预览的一块。前端按 `next` 继续请求，直到 `eof`，因此能看完整文件。
///
/// 内容以原始字节的 base64 返回，由前端用 `TextDecoder(encoding, {stream:true})`
/// 流式解码 —— 这样跨块的 GBK 双字节、UTF-8 三字节字符都不会被切坏，
/// 后端也不必为每种编码各写一遍边界回溯。
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct FileChunk {
    path: String,
    name: String,
    /// 远端真实大小（字节）
    size: u64,
    /// 本块起点
    offset: u64,
    /// 本块实际返回的字节数
    read: u64,
    /// 下一块的起点；等于 size 表示读完
    next: u64,
    /// 已经读到文件末尾
    eof: bool,
    /// 是否判定为二进制（只在首块判定），此时 bytes 为空
    binary: bool,
    /// 内容所用编码的 WHATWG 标签（UTF-8 / GBK / Big5 / `Shift_JIS`…）
    encoding: String,
    /// 原始字节的 base64
    bytes: String,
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

fn session_of(state: &SshState, id: &str) -> AppResult<Arc<SftpSession>> {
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
        .clone();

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
    let sftp = session_of(state, id)?;
    let target = if path.trim().is_empty() { ".".to_string() } else { path };

    let rd = sftp
        .read_dir(target.clone())
        .await
        .map_err(|e| format!("读取目录失败：{e}"))?;

    let mut out: Vec<RemoteEntry> = rd
        .filter_map(|e| {
            let name = e.file_name().clone();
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
                mtime: meta.mtime.map_or(0, u64::from),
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
    let sftp = session_of(state, id)?;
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
    let sftp = session_of(state, id)?;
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
    let sftp = session_of(state, id)?;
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

// ---------------------------------------------------------------- 预览

/// 粗略判定二进制：含 NUL，或控制字符占比过高。
///
/// 只用于首块，命中就整份文件不渲染文本 —— 把真正的二进制当文本画出来
/// 会直接糊满一屏乱码，比提示「看不了」更糟。
fn looks_binary(bytes: &[u8]) -> bool {
    let head = &bytes[..bytes.len().min(PREVIEW_SNIFF_BYTES)];
    if head.is_empty() {
        return false;
    }
    if head.contains(&0) {
        return true;
    }
    let ctrl = head
        .iter()
        .filter(|&&b| b < 0x09 || (0x0e..0x20).contains(&b) || b == 0x7f)
        .count();
    ctrl * 100 / head.len() > 10
}

/// 判断内容编码：BOM 优先，其次合法 UTF-8，最后交给 chardetng 统计探测。
///
/// 纯 ASCII 也是合法 UTF-8，会走第二条分支直接判定 UTF-8，
/// 不会被探测器猜成 windows-1252 之类。
fn detect_encoding(head: &[u8]) -> &'static Encoding {
    if let Some((enc, _)) = Encoding::for_bom(head) {
        return enc;
    }
    if std::str::from_utf8(head).is_ok() {
        return encoding_rs::UTF_8;
    }
    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(head, true);
    detector.guess(None, true)
}

/// 读取远端文本文件的一块。`offset` 为字节偏移，首块传 0；
/// `encoding` 首块传 `None`，之后把上次返回的标签带回来，
/// 保证整份文件始终用同一套编码解码。
pub(crate) async fn read_chunk(
    state: &SshState,
    id: &str,
    path: String,
    offset: u64,
    encoding: Option<String>,
) -> AppResult<FileChunk> {
    let sftp = session_of(state, id)?;

    let meta = sftp
        .metadata(path.as_str())
        .await
        .map_err(|e| format!("读取文件属性失败：{e}"))?;
    if meta.file_type().is_dir() {
        return Err("这是一个目录，无法查看内容".into());
    }
    let size = meta.size.unwrap_or(0);
    let name = base_name(&path);

    // 文件在阅读期间被截短：别再越界要数据
    if offset > 0 && size > 0 && offset >= size {
        return Ok(FileChunk {
            name,
            path,
            size,
            offset,
            read: 0,
            next: size,
            eof: true,
            binary: false,
            encoding: encoding.unwrap_or_else(|| "UTF-8".into()),
            bytes: String::new(),
        });
    }

    let mut file = sftp
        .open(path.as_str())
        .await
        .map_err(|e| format!("打开文件失败：{e}"))?;
    if offset > 0 {
        file.seek(SeekFrom::Start(offset))
            .await
            .map_err(|e| format!("定位文件失败：{e}"))?;
    }

    // 不按 size 预分配：有的服务器 stat 返回 0，实际文件很大
    let mut buf: Vec<u8> = Vec::with_capacity(PREVIEW_CHUNK_BYTES.min(64 * 1024));
    let mut chunk = vec![0u8; TRANSFER_CHUNK.min(PREVIEW_CHUNK_BYTES)];
    while buf.len() < PREVIEW_CHUNK_BYTES {
        let want = (PREVIEW_CHUNK_BYTES - buf.len()).min(chunk.len());
        let n = file
            .read(&mut chunk[..want])
            .await
            .map_err(|e| format!("读取文件失败：{e}"))?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);
    }
    // File 的 Drop 里已经 close_nowait，这里 drop 即释放远端句柄
    drop(file);

    // 只有首块做二进制嗅探，后续块不必重复判断
    if offset == 0 && looks_binary(&buf) {
        return Ok(FileChunk {
            name,
            path,
            size,
            offset,
            read: buf.len() as u64,
            next: offset,
            eof: true,
            binary: true,
            encoding: "UTF-8".into(),
            bytes: String::new(),
        });
    }

    let short = buf.len() < PREVIEW_CHUNK_BYTES;
    // 首块探测编码；后续块沿用客户端带回来的标签，避免整份文件混用两套解码
    let enc = if offset == 0 {
        detect_encoding(&buf)
    } else {
        encoding
            .as_deref()
            .and_then(|label| Encoding::for_label(label.as_bytes()))
            .unwrap_or(encoding_rs::UTF_8)
    };

    let read = buf.len() as u64;
    let next = offset + read;
    Ok(FileChunk {
        name,
        path,
        size,
        offset,
        read,
        next,
        // size 为 0 表示服务端没给大小，此时只能靠「读不满一块」判断到底
        eof: short || (size > 0 && next >= size),
        binary: false,
        encoding: enc.name().to_string(),
        bytes: B64.encode(&buf),
    })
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
    let sftp = session_of(state, id)?;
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
pub(crate) fn upload(
    sink: Arc<dyn EventSink>,
    state: &SshState,
    id: &str,
    local_paths: Vec<String>,
    remote_dir: String,
) -> AppResult<Vec<String>> {
    let sftp = session_of(state, id)?;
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
            let total = tokio::fs::metadata(&path).await.map_or(0, |m| m.len());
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
pub(crate) fn download(
    sink: Arc<dyn EventSink>,
    state: &SshState,
    id: &str,
    remote_paths: Vec<String>,
    local_dir: String,
) -> AppResult<Vec<String>> {
    let sftp = session_of(state, id)?;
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

    #[test]
    fn detects_utf8_and_gbk() {
        let text = "这是一段用于编码探测的中文文本，样本要足够长，否则统计模型容易猜偏到别的编码上去。";
        assert_eq!(detect_encoding(text.as_bytes()).name(), "UTF-8");
        let (gbk, _, _) = encoding_rs::GBK.encode(text);
        assert_eq!(detect_encoding(gbk.as_ref()).name(), "GBK");
    }

    #[test]
    fn detects_bom_over_content() {
        let mut bytes = vec![0xEF, 0xBB, 0xBF];
        bytes.extend_from_slice(b"plain ascii");
        assert_eq!(detect_encoding(&bytes).name(), "UTF-8");
    }
}