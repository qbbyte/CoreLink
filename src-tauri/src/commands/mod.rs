//! Tauri 命令层：只负责参数解包、调用下层业务、把错误映射给前端。
//!
//! 业务实现放在 `crate::ssh` / `crate::sftp` / `crate::sessions` 等模块里，
//! 这里不写协议细节，方便后续把业务层与 Tauri 运行时彻底解耦后单独测试。

pub mod credential;
pub mod host;
pub mod local_fs;
pub mod session;
pub mod sftp;
pub mod ssh;
