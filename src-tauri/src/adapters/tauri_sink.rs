//! `EventSink` 的 Tauri 实现：把领域事件转发成窗口事件。

use std::sync::Arc;

use tauri::{AppHandle, Emitter};

use crate::events::{self, EventSink, LogData, LogExit, PtyData, PtyExit, TransferProgress};

/// 包一层 `AppHandle`，让领域层不必认识 Tauri。
pub struct TauriSink {
    app: AppHandle,
}

impl TauriSink {
    pub fn new(app: AppHandle) -> Self {
        Self { app }
    }
}

/// 命令层统一用这个把 `AppHandle` 变成端口对象。
pub fn sink_of(app: &AppHandle) -> Arc<dyn EventSink> {
    Arc::new(TauriSink::new(app.clone()))
}

impl EventSink for TauriSink {
    fn pty_data(&self, payload: PtyData) {
        let _ = self.app.emit(events::PTY_DATA, payload);
    }

    fn pty_exit(&self, payload: PtyExit) {
        let _ = self.app.emit(events::PTY_EXIT, payload);
    }

    fn transfer(&self, payload: TransferProgress) {
        let _ = self.app.emit(events::SFTP_PROGRESS, payload);
    }

    fn log_data(&self, payload: LogData) {
        let _ = self.app.emit(events::LOG_DATA, payload);
    }

    fn log_exit(&self, payload: LogExit) {
        let _ = self.app.emit(events::LOG_EXIT, payload);
    }
}
