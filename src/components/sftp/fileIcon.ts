/**
 * 按扩展名挑文件图标：全部 14px / 1.5px 线宽，只有颜色区分类型。
 * 纯函数，不碰状态，方便列表与右键菜单共用。
 */

import { File, FileArchive, FileCode, FileImage, Folder } from "lucide-vue-next";

export interface FileIcon {
  icon: unknown;
  color: string;
}

const IMAGE = /\.(png|jpg|jpeg|gif|svg|webp)$/i;
const CODE = /\.(js|ts|vue|java|rs|py|go|css|html|json|yml|yaml|sh)$/i;
const ARCHIVE = /\.(gz|zip|tar|7z|rar)$/i;

export function iconOf(e: { dir: boolean; name: string }): FileIcon {
  if (e.dir) return { icon: Folder, color: "var(--c-accent)" };
  if (IMAGE.test(e.name)) return { icon: FileImage, color: "#8250df" };
  if (CODE.test(e.name)) return { icon: FileCode, color: "#0b7285" };
  if (ARCHIVE.test(e.name)) return { icon: FileArchive, color: "var(--c-text-secondary)" };
  return { icon: File, color: "var(--c-text-tertiary)" };
}

/** POSIX 单引号转义：远端路径里的空格、$、括号不会被 shell 解释 */
export function quotePath(p: string): string {
  return `'${p.replace(/'/g, `'\\''`)}'`;
}
