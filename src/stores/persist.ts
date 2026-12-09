/**
 * 本地持久化的读取逻辑（主题、字体、登录脚本）。
 *
 * 单独成文件是为了不让 `stores/index.ts` 与 `stores/ui.ts` 互相 import：
 * 两边都只依赖这里，方向单一。
 */

import type { TermFont, TermTheme } from "../types";

/**
 * localStorage 的 key 沿用改名前的 `corelink.` 前缀：它们是内部标识，用户看不到，
 * 改前缀只会让已有用户的主题、字体、登录脚本凭空重置。对外叫 CoreTerm，对内照旧。
 */
const KEY_FONT = "corelink.termFont";
const KEY_THEME = "corelink.termTheme";
const KEY_SCRIPT = "corelink.loginScript";
const KEY_CLEAR = "corelink.loginScriptClear";

/**
 * 旧版「冒号风格」模板（`\u@\h:` + 绿色）已下线：命中这条特征就当作空脚本，
 * 让老用户回到服务器原生提示符，而不是继续背着一个我们不再提供的样式。
 */
const LEGACY_COLON_PS1 = "export PS1='\\[\\e[32m\\]\\u@\\h";

export function readTermFont(): TermFont {
  try {
    const raw = localStorage.getItem(KEY_FONT);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<TermFont>;
      return {
        family: typeof parsed.family === "string" ? parsed.family : "Cascadia Mono",
        size: typeof parsed.size === "number" ? parsed.size : 13.5,
      };
    }
  } catch {
    // 解析失败用默认值
  }
  return { family: "Cascadia Mono", size: 13.5 };
}

export function writeTermFont(font: TermFont) {
  try {
    localStorage.setItem(KEY_FONT, JSON.stringify(font));
  } catch {
    // 隐私模式或非浏览器环境，忽略
  }
}

export function readTermTheme(): TermTheme {
  try {
    const v = localStorage.getItem(KEY_THEME);
    if (v === "light" || v === "dark") return v;
  } catch {
    // 忽略
  }
  return "dark";
}

export function writeTermTheme(mode: TermTheme) {
  try {
    localStorage.setItem(KEY_THEME, mode);
  } catch {
    // 忽略
  }
}

export function readLoginScript(): string {
  try {
    const v = localStorage.getItem(KEY_SCRIPT) ?? "";
    if (v.trimStart().startsWith(LEGACY_COLON_PS1)) {
      localStorage.removeItem(KEY_SCRIPT);
      return "";
    }
    return v;
  } catch {
    return "";
  }
}

export function writeLoginScript(text: string) {
  try {
    localStorage.setItem(KEY_SCRIPT, text);
  } catch {
    // 忽略
  }
}

export function readLoginClear(): boolean {
  try {
    return localStorage.getItem(KEY_CLEAR) !== "0";
  } catch {
    return true;
  }
}

export function writeLoginClear(on: boolean) {
  try {
    localStorage.setItem(KEY_CLEAR, on ? "1" : "0");
  } catch {
    // 忽略
  }
}
