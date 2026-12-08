/**
 * 字节与文本之间的转换小工具。
 *
 * 后端把终端输出、文件内容都以 base64 原样传原始字节，避免在 Rust 侧
 * 按字符串切分时切坏多字节字符；解码统一交给浏览器 TextDecoder。
 */

/** base64 → 原始字节 */
export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * 按 WHATWG 标签建解码器（UTF-8 / GBK / Big5 / Shift_JIS …）。
 * 标签非法或内核不支持时退回 UTF-8，宁可乱码也不要整个预览挂掉。
 */
export function makeDecoder(encoding: string): TextDecoder {
  try {
    return new TextDecoder(encoding, { fatal: false });
  } catch {
    return new TextDecoder("utf-8", { fatal: false });
  }
}
