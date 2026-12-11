/** 展示用的数值格式化：文件大小、速度、时间戳。 */

/**
 * 字节数 / 速率共用。速率是浮点数，`975.6815360470276 B/s` 这种必须收敛成
 * `976 B/s`——面板上只有一个数字的位置，小数位再多也是噪声。
 */
export function fmtSize(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1023.5) {
    // 小于 10 字节时保留一位，免得 0.4 B/s 被抹成 0
    return n < 10 ? `${n.toFixed(1)} B` : `${Math.round(n)} B`;
  }
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function fmtSpeed(n: number): string {
  return `${fmtSize(n)}/s`;
}

/** unix 秒 → MM-DD HH:mm；0 表示未知 */
export function fmtTime(secs: number): string {
  if (!secs) return "—";
  const d = new Date(secs * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
