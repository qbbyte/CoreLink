import { describe, expect, it } from "vitest";

import type { TransferTask } from "../types";
import { labelOf, pctOf } from "./transfer";

function task(patch: Partial<TransferTask>): TransferTask {
  return {
    id: "t",
    name: "dist",
    dir: "up",
    target: "/var/www",
    size: 100,
    transferred: 0,
    files: 1,
    doneFiles: 0,
    speed: 0,
    status: "running",
    ...patch,
  };
}

describe("pctOf", () => {
  it("按已传字节算百分比并四舍五入", () => {
    expect(pctOf(task({ size: 200, transferred: 50 }))).toBe(25);
    expect(pctOf(task({ size: 300, transferred: 100 }))).toBe(33);
    expect(pctOf(task({ size: 300, transferred: 2 }))).toBe(1);
  });

  it("完成态固定 100，哪怕字节数没对齐", () => {
    // 远端报的 size 常常比实际写入的多一点，按比例算会停在 99%
    expect(pctOf(task({ size: 1000, transferred: 990, status: "done" }))).toBe(100);
  });

  it("服务端没给大小时不假装有进度", () => {
    expect(pctOf(task({ size: 0, transferred: 0 }))).toBe(0);
    expect(pctOf(task({ size: 0, transferred: 4096 }))).toBe(0);
  });

  it("超过总量时夹在 100", () => {
    expect(pctOf(task({ size: 100, transferred: 250 }))).toBe(100);
  });
});

describe("labelOf", () => {
  it("进行中不显示标签", () => {
    expect(labelOf("running")).toBe("");
  });

  it("结束态给中文标签", () => {
    expect(labelOf("done")).toBe("完成");
    expect(labelOf("failed")).toBe("失败");
  });
});
