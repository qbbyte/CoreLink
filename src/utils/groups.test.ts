import { describe, expect, it } from "vitest";

import {
  allGroupPaths,
  assignPlan,
  dissolvePlan,
  groupTree,
  isInside,
  joinGroup,
  movePlan,
  normalizeGroup,
  parentOf,
  rebase,
  renamePlan,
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

  it("空目录也能长成节点，计数为 0 且不会重复", () => {
    const tree = groupTree(sessions, ["生产/华南", "生产/华东", "空的/子层"]);
    const prod = tree.find((n) => n.path === "生产")!;
    const south = prod.children.find((n) => n.path === "生产/华南")!;
    expect(south.total).toBe(0);
    // 已经由主机带出来的「生产/华东」不该因为空目录记录再出现一份
    expect(prod.children.filter((n) => n.path === "生产/华东")).toHaveLength(1);
    expect(prod.total).toBe(3);
    expect(tree.find((n) => n.path === "空的")!.children[0].path).toBe("空的/子层");
  });

  it("手动顺序优先于拼音，未列出的名字仍按拼音跟在后面", () => {
    const tree = groupTree(sessions, [], { "": ["测试", "生产"] });
    expect(tree.map((n) => n.name)).toEqual(["测试", "生产", UNGROUPED]);
    // 子层没排过，仍按拼音
    const prod = tree.find((n) => n.path === "生产")!;
    expect(prod.children.map((n) => n.name)).toEqual(["华北", "华东"]);
  });
});

describe("allGroupPaths", () => {
  it("给出每一层的完整路径，去重且有序", () => {
    const paths = allGroupPaths([host("a", "生产/华东/Web"), host("b", "生产/华东")]);
    expect(paths).toEqual(["生产", "生产/华东", "生产/华东/Web"]);
  });
});

describe("joinGroup / parentOf / rebase", () => {
  it("拼接与拆父级", () => {
    expect(joinGroup("生产", "华东")).toBe("生产/华东");
    expect(joinGroup("", "生产")).toBe("生产");
    expect(parentOf("生产/华东/Web")).toBe("生产/华东");
    expect(parentOf("生产")).toBe("");
  });

  it("前缀替换保留后缀；根级挪动时去掉前缀", () => {
    expect(rebase("生产/华东/Web", "生产/华东", "机房A")).toBe("机房A/Web");
    expect(rebase("生产/华东", "生产/华东", "机房A")).toBe("机房A");
    expect(rebase("生产/华东", "生产/华东", "")).toBe("华东");
    expect(rebase("测试/功能", "生产", "机房A")).toBe("测试/功能");
  });

  it("isInside 不把自身算成子孙", () => {
    expect(isInside("生产/华东", "生产")).toBe(true);
    expect(isInside("生产", "生产")).toBe(false);
    expect(isInside("生产2", "生产")).toBe(false);
  });
});

describe("movePlan", () => {
  const sessions = [
    host("a", "生产/华东"),
    host("b", "生产/华东"),
    host("c", "生产/华北"),
    host("d", ""),
  ];

  it("整棵子树跟着走，兄弟目录不动", () => {
    const plan = movePlan(sessions, "生产/华东", "机房A");
    expect(plan).toEqual([
      { id: "a", group: "机房A/华东" },
      { id: "b", group: "机房A/华东" },
    ]);
  });

  it("挪到根级", () => {
    const plan = movePlan(sessions, "生产/华东", "");
    expect(plan).toEqual([
      { id: "a", group: "华东" },
      { id: "b", group: "华东" },
    ]);
  });

  it("原地不动 / 拖进自己子孙 都不产生改动", () => {
    expect(movePlan(sessions, "生产/华东", "生产")).toEqual([]);
    expect(movePlan(sessions, "生产", "生产/华东")).toEqual([]);
    expect(movePlan(sessions, "不存在", "")).toEqual([]);
  });
});

describe("renamePlan / dissolvePlan / assignPlan", () => {
  const sessions = [host("a", "生产/华东/Web"), host("b", "生产/华东"), host("c", "")];

  it("改名带着子树一起走", () => {
    expect(renamePlan(sessions, "生产", "线上")).toEqual([
      { id: "a", group: "线上/华东/Web" },
      { id: "b", group: "线上/华东" },
    ]);
  });

  it("空名字与同名都不改", () => {
    expect(renamePlan(sessions, "生产", "  ")).toEqual([]);
    expect(renamePlan(sessions, "生产", "生产")).toEqual([]);
  });

  it("解散目录退回未分组，主机不删", () => {
    expect(dissolvePlan(sessions, "生产")).toEqual([
      { id: "a", group: "" },
      { id: "b", group: "" },
    ]);
  });

  it("放进目录只是改 group，路径会先收敛", () => {
    expect(assignPlan(["c"], " 生产 // 华东 ")).toEqual([{ id: "c", group: "生产/华东" }]);
  });
});
