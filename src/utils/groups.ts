/**
 * 会话分组的路径工具。
 *
 * 分组不是一张独立的表，就是会话上的一个字符串：`生产/华东/Web`。
 * 这样存盘格式不变（老数据的 `生产` 天然就是一层），空分组也不会残留 ——
 * 树是从会话里现算出来的，删掉最后一台机器，那个文件夹自己就没了。
 */

import type { SessionMeta } from "../types";

export const GROUP_SEP = "/";
/** 没填分组的主机挂在这个虚拟节点下（path 为空串） */
export const UNGROUPED = "未分组";

/** 把 ` a / b ` 这类输入收敛成 `a/b`：去首尾空格、丢掉空段 */
export function normalizeGroup(raw: string): string {
  return raw
    .split(GROUP_SEP)
    .map((s) => s.trim())
    .filter(Boolean)
    .join(GROUP_SEP);
}

/** 路径拆段；空分组返回空数组 */
export function splitGroup(group: string): string[] {
  return normalizeGroup(group).split(GROUP_SEP).filter(Boolean);
}

/** 分组路径的显示名（最后一段） */
export function leafName(group: string): string {
  const parts = splitGroup(group);
  return parts.length ? parts[parts.length - 1] : "";
}

/** 某台主机是否属于 `path` 这棵子树（含自身） */
export function underGroup(group: string, path: string): boolean {
  const g = normalizeGroup(group);
  if (!path) return g === "";
  return g === path || g.startsWith(`${path}${GROUP_SEP}`);
}

export interface GroupNode {
  /** 完整路径，根级节点就是它自己的名字；未分组节点为空串 */
  path: string;
  /** 显示名（路径最后一段，或「未分组」） */
  name: string;
  depth: number;
  /** 直接挂在这一层的会话数 */
  own: number;
  /** 含所有子目录的会话数 */
  total: number;
  children: GroupNode[];
}

interface Draft {
  node: GroupNode;
  kids: Map<string, Draft>;
}

function emptyNode(path: string, name: string, depth: number): Draft {
  return {
    node: { path, name, depth, own: 0, total: 0, children: [] },
    kids: new Map(),
  };
}

/**
 * 从会话列表算出分组树。
 *
 * 排序：同级按名字做 `localeCompare("zh")`，中文按拼音排，`未分组` 永远在最后 ——
 * 它不是一个真的分组，放在中间会打乱「按字母找组」的肌肉记忆。
 */
export function groupTree(sessions: SessionMeta[]): GroupNode[] {
  const roots = new Map<string, Draft>();

  const ensure = (parts: string[]): Draft => {
    let level = roots;
    let parent: Draft | null = null;
    let path = "";
    for (let i = 0; i < parts.length; i += 1) {
      path = path ? `${path}${GROUP_SEP}${parts[i]}` : parts[i];
      let d = level.get(parts[i]);
      if (!d) {
        d = emptyNode(path, parts[i], i);
        level.set(parts[i], d);
        if (parent) parent.node.children.push(d.node);
      }
      parent = d;
      level = d.kids;
    }
    return parent!;
  };

  let ungrouped: Draft | null = null;

  for (const s of sessions) {
    const parts = splitGroup(s.group);
    if (parts.length) {
      ensure(parts).node.own += 1;
    } else {
      if (!ungrouped) {
        // 空 path 就是「未分组」这个虚拟节点，排序时固定排最后
        ungrouped = emptyNode("", UNGROUPED, 0);
        roots.set(UNGROUPED, ungrouped);
      }
      ungrouped.node.own += 1;
    }
  }

  // total = 自身 + 所有子孙，自底向上累加一遍
  const sum = (n: GroupNode): number => {
    n.total = n.own + n.children.reduce((acc, c) => acc + sum(c), 0);
    return n.total;
  };

  const list = [...roots.values()].map((d) => d.node);
  for (const n of list) sum(n);

  const sort = (nodes: GroupNode[]) => {
    nodes.sort((a, b) => {
      const au = a.path === "";
      const bu = b.path === "";
      if (au !== bu) return au ? 1 : -1;
      return a.name.localeCompare(b.name, "zh");
    });
    nodes.forEach((n) => sort(n.children));
  };
  sort(list);

  return list;
}

/** 树里所有分组的完整路径（新建会话时给建议用），不含「未分组」 */
export function allGroupPaths(sessions: SessionMeta[]): string[] {
  const set = new Set<string>();
  for (const s of sessions) {
    const parts = splitGroup(s.group);
    for (let i = 1; i <= parts.length; i += 1) set.add(parts.slice(0, i).join(GROUP_SEP));
  }
  return [...set].sort((a, b) => a.localeCompare(b, "zh"));
}
