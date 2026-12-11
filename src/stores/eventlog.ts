/**
 * 应用事件日志：连接/断开、传输收尾、转发启停各记一行。
 *
 * 只记「这台机器上此刻发生了什么」，不碰远端内容 —— 终端里敲了什么、
 * 屏幕上回了什么都不会进来，所以它既不是审计日志，也不能替代 `journalctl`。
 * 放在内存里，重启即清空，不落盘。
 */

import { reactive } from "vue";

export type LogLevel = "info" | "warn" | "error";

export interface LogEvent {
  id: number;
  /** 毫秒时间戳，展示时只取时分秒 */
  at: number;
  level: LogLevel;
  /** 来源分类：连接 / 传输 / 转发 / 错误 */
  scope: string;
  text: string;
}

/** 只留最近这些条，避免长时间挂着把内存长满 */
const MAX = 300;

export const logState = reactive({
  events: [] as LogEvent[],
  seq: 0,
});

export function pushLog(level: LogLevel, scope: string, text: string) {
  logState.seq += 1;
  logState.events.push({ id: logState.seq, at: Date.now(), level, scope, text });
  if (logState.events.length > MAX) {
    logState.events.splice(0, logState.events.length - MAX);
  }
}

export function clearLogs() {
  logState.events = [];
}
