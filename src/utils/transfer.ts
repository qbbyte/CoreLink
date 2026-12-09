/**
 * 传输队列的展示计算。
 *
 * 抽成纯函数是为了能单测：进度条和状态标签在抽屉里被反复重算，
 * 边界（0 字节、传完但字节数没对齐、失败态）出错的代价是进度条看起来"卡住"。
 */

import type { TransferTask } from "../types";

type PctInput = Pick<TransferTask, "size" | "transferred" | "status">;

/**
 * 进度百分比。
 *
 * - 已完成的直接给 100：远端报的 size 有时比实际写入的字节数大，
 *   按比例算会永远停在 99%，看着像卡死
 * - size 为 0（服务端没给大小）时不假装有进度，返回 0
 */
export function pctOf(t: PctInput): number {
  if (t.status === "done") return 100;
  if (!t.size) return 0;
  return Math.min(100, Math.round((t.transferred / t.size) * 100));
}

/** 结束态的中文标签；进行中不显示标签，返回空串 */
export function labelOf(status: string): string {
  if (status === "done") return "完成";
  if (status === "failed") return "失败";
  return "";
}
