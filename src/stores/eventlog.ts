/**
 * 应用事件日志：连接/断开、传输收尾、转发启停各记一行。
 *
 * 只记「这台机器上此刻发生了什么」，不碰远端内容 —— 终端里敲了什么、
 * 屏幕上回了什么都不会进来，所以它既不是审计日志，也不能替代 `journalctl`。
 * 落盘在 localStorage，重启后接着往下记，只保留最近 `MAX` 条。
 */

import { reactive } from "vue";

import { readLogs, writeLogs } from "./persist";

export type LogLevel = "info" | "warn" | "error";

export interface LogEvent {
  id: number;
  /** 毫秒时间戳，展示时只取时分秒 */
  at: number;
  level: LogLevel;
  scope: string;
  text: string;
}

/** 只留最近这些条，避免长时间挂着把内存长满 */
const MAX = 300;

/** 上次退出时留下的记录：按 id 续号，避免新旧条目撞 key */
const restored = readLogs();

export const logState = reactive({
  events: restored as LogEvent[],
  seq: restored.reduce((max, e) => Math.max(max, e.id), 0),
});

/**
 * 落盘用防抖：传输密集时一秒能推几十条，每条都写一次 localStorage 会卡主线程。
 * 600ms 的窗口对「重启后接着看」完全够用，真异常退出最多丢最后半秒。
 */
let saveTimer: number | null = null;
function scheduleSave() {
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    writeLogs(logState.events);
  }, 600);
}

function flush() {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  writeLogs(logState.events);
}

export function pushLog(level: LogLevel, scope: string, text: string) {
  logState.seq += 1;
  logState.events.push({ id: logState.seq, at: Date.now(), level, scope, text });
  if (logState.events.length > MAX) {
    logState.events.splice(0, logState.events.length - MAX);
  }
  scheduleSave();
}

/** 手动清空：内存与存档一起清，垃圾桶点了之后重启也不该再冒出来 */
export function clearLogs() {
  logState.events = [];
  flush();
}

// 关窗/刷新前把防抖窗口里那几条补写进去
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", flush);
}
