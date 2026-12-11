import { describe, expect, it } from "vitest";

import {
  allGroupPaths,
  groupTree,
  normalizeGroup,
  splitGroup,
  underGroup,
  UNGROUPED,
} from "./groups";

function host(name: string, group: string) {
  return {
    id: name,
    name,
    host: "10.0.0.1",
    port: 22,
    user: "root",
    auth: "password" as const,
    group,
  };
}

describe("normalizeGroup", () => {
  it("去掉空格与空段", () => {
    expect(normalizeGroup("  生产 / 华东 / ")).toBe("生产/华东");
    expect(normalizeGroup("生产//华东")).toBe("生产/华东");
    expect(normalizeGroup("   ")).toBe("");
  });
});

describe("splitGroup", () => {
  it("按层级拆开；空分组是空数组", () => {
    expect(splitGroup("生产/华东/Web")).toEqual(["生产", "华东", "Web"]);
    expect(splitGroup("")).toEqual([]);
  });
});

describe("underGroup", () => {
  it("父目录包含所有子孙，兄弟目录不串", () => {
    expect(underGroup("生产/华东", "生产")).toBe(true);
    expect(underGroup("生产/华东", "生产/华东")).toBe(true);
    expect(underGroup("生产/华北", "生产/华东")).toBe(false);
    // 前缀相同但不是同一支：「生产2」不该被「生产」收进去
    expect(underGroup("生产2", "生产")).toBe(false);
  });

  it("空 path 只匹配未分组", () => {
    expect(underGroup("", "")).toBe(true);
    expect(underGroup("生产", "")).toBe(false);
  });
});

describe("groupTree", () => {
  const sessions = [
    host("a", "生产/华东"),
    host("b", "生产/华东/Web"),
    host("c", "生产/华北"),
    host("d", ""),
    host("e", "测试"),
  ];

  it("多层路径长成树，total 逐级累加", () => {
    const tree = groupTree(sessions);
    const prod = tree.find((n) => n.path === "生产")!;
    expect(prod.total).toBe(3);
    expect(prod.own).toBe(0);
    const east = prod.children.find((n) => n.path === "生产/华东")!;
    expect(east.own).toBe(1);
    expect(east.total).toBe(2);
    expect(east.children[0].name).toBe("Web");
  });

  it("未分组永远排在最后", () => {
    const tree = groupTree(sessions);
    expect(tree[tree.length - 1].name).toBe(UNGROUPED);
    expect(tree[tree.length - 1].path).toBe("");
    expect(tree[tree.length - 1].total).toBe(1);
  });

  it("没有会话就没有树", () => {
    expect(groupTree([])).toEqual([]);
  });
});

describe("allGroupPaths", () => {
  it("给出每一层的完整路径，去重且有序", () => {
    const paths = allGroupPaths([host("a", "生产/华东/Web"), host("b", "生产/华东")]);
    expect(paths).toEqual(["生产", "生产/华东", "生产/华东/Web"]);
  });
});
