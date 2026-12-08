/**
 * 统一提取错误文案。
 *
 * 后端所有命令都返回 `AppError`，序列化成 `{ kind, message }`：
 * `kind` 用于分支判断（如 hostKeyUnknown），`message` 直接展示。
 * 这里兜住三种情况：已序列化的对象、极少数字符串错误、以及拿不到 message 的意外。
 */
export function errText(e: unknown, fallback: string): string {
  if (typeof e === "string") return e;
  const message = (e as { message?: unknown } | null)?.message;
  return typeof message === "string" && message ? message : fallback;
}
