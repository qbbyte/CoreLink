import { describe, expect, it } from "vitest";

import { visibleRange } from "./virtual";

const ROW = 26;

describe("visibleRange", () => {
  it("空列表不渲染任何行", () => {
    expect(visibleRange(0, 500, ROW, 0)).toEqual({ start: 0, end: 0 });
  });

  it("行高为 0 时不除零，直接当作空", () => {
    expect(visibleRange(0, 500, 0, 100)).toEqual({ start: 0, end: 0 });
  });

  it("未滚动时从 0 开始，覆盖一屏 + overscan", () => {
    // 500px 可视 ≈ 19.2 行 → 20，上 overscan 被 clamp 到 0，下 6
    expect(visibleRange(0, 500, ROW, 1000, 6)).toEqual({ start: 0, end: 26 });
  });

  it("滚到中间时上下各留 overscan", () => {
    const top = ROW * 100;
    const r = visibleRange(top, 500, ROW, 1000, 6);
    expect(r.start).toBe(94);
    expect(r.end).toBe(126);
  });

  it("滚到底不会越界", () => {
    // 1000 行共 26000px，最后一步可视区高 500
    const r = visibleRange(26000 - 500, 500, ROW, 1000, 6);
    expect(r.end).toBe(1000);
    expect(r.start).toBeLessThanOrEqual(r.end);
  });

  it("列表不足一屏时全量渲染", () => {
    expect(visibleRange(0, 500, ROW, 3)).toEqual({ start: 0, end: 3 });
  });

  it("overscan 超过总行数也只取到末尾", () => {
    expect(visibleRange(0, 100, ROW, 5, 100)).toEqual({ start: 0, end: 5 });
  });
});
