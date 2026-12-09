//! 全局常量：时间、缓冲、路径与协议默认值。
//!
//! 这些数值此前散落在各模块里，改一处要全局搜索；集中后既能一眼看清运行参数，
//! 也便于后续做成可配置项（用户自定义超时、分块大小等）。

use std::time::Duration;

/// 建立 SSH 连接的总超时。握手（TCP + KEX + 认证）超过这个时间即判定失败。
pub const CONNECT_TIMEOUT: Duration = Duration::from_secs(15);

/// 主动保活间隔。挂机时靠 keepalive 维持连接，而不是等服务端空闲超时踢人。
pub const KEEPALIVE_INTERVAL: Duration = Duration::from_secs(30);

/// 连续多少次 keepalive 无回应才判定断线。
pub const KEEPALIVE_MAX_MISSED: usize = 3;

/// SFTP 与本地文件之间单次读写块大小。
pub const TRANSFER_CHUNK: usize = 64 * 1024;

/// 传输进度事件的最小发送间隔，避免每块都触发一次前端重渲染。
pub const TRANSFER_TICK: Duration = Duration::from_millis(120);

/// 文本预览单次读取的块大小。前端按块累加，滚到底部再要下一块，
/// 因此再大的日志也能读完，而单次 IPC 不会超过这个量。
pub const PREVIEW_CHUNK_BYTES: usize = 256 * 1024;

/// 判定二进制文件时检查的头部长度（只看首块）。
pub const PREVIEW_SNIFF_BYTES: usize = 8 * 1024;

/// 终端默认列数：前端未传尺寸时的兜底值。
pub const DEFAULT_PTY_COLS: u32 = 120;

/// 终端默认行数：前端未传尺寸时的兜底值。
pub const DEFAULT_PTY_ROWS: u32 = 32;

/// 允许的终端列数范围，超出视为异常输入并夹紧。
pub const PTY_COLS_RANGE: std::ops::RangeInclusive<u32> = 20..=500;

/// 允许的终端行数范围。
pub const PTY_ROWS_RANGE: std::ops::RangeInclusive<u32> = 5..=300;

/// 申请的终端类型。256 色是服务端识别度最好的一种。
pub const TERM_TYPE: &str = "xterm-256color";

// ---------------------------------------------------------------- 端口转发

/// 端口转发默认绑定地址：只暴露在本机，避免误开成公网代理。
pub const FORWARD_BIND_HOST: &str = "127.0.0.1";

// ---------------------------------------------------------------- 资源监控

/// 单次资源采样的超时。走的是已建立的 SSH 连接，正常在 10–50ms 内返回；
/// 超过这个时间说明链路或远端出了问题，宁可报错也不要让面板一直转圈。
pub const SYSMON_TIMEOUT: Duration = Duration::from_secs(6);

/// 端口扫描的超时。`ss -p` 要遍历 `/proc/*/fd`，机器忙时比采样慢一些。
pub const PORT_SCAN_TIMEOUT: Duration = Duration::from_secs(6);

/// 单次 `exec` 收集输出的上限。采样与端口扫描都只是几十 KB，
/// 设个硬上限是为了防止远端命令写错把内存吃满。
pub const MAX_EXEC_BYTES: usize = 512 * 1024;

// ---------------------------------------------------------------- 本地存储

/// 应用数据目录名（`%APPDATA%\CoreTerm`、`~/.local/share/CoreTerm` 等）。
pub const APP_DIR: &str = "CoreTerm";

/// 改名前的数据目录名。只在启动迁移时引用，新代码一律用 [`APP_DIR`]。
pub const APP_DIR_LEGACY: &str = "coreLink";

/// 会话配置文件。
pub const SESSIONS_FILE: &str = "sessions.json";

/// 主机密钥指纹文件（OpenSSH `known_hosts` 格式）。
pub const KNOWN_HOSTS_FILE: &str = "known_hosts";

/// 系统凭据库里使用的服务名。
pub const CRED_SERVICE: &str = "CoreTerm";

/// 改名前的凭据服务名。读取时兜底尝试，避免已保存的密码因为改名读不到。
pub const CRED_SERVICE_LEGACY: &str = "coreLink";
