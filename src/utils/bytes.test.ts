import { describe, expect, it } from "vitest";

import { b64ToBytes, makeDecoder } from "./bytes";

describe("b64ToBytes", () => {
  it("还原成原始字节", () => {
    expect(Array.from(b64ToBytes("aGk="))).toEqual([104, 105]);
  });

  it("中文是多字节，解码后长度按字节算", () => {
    // "终" 的 UTF-8 是 E7 BB 88
    const bytes = b64ToBytes("57uI");
    expect(Array.from(bytes)).toEqual([0xe7, 0xbb, 0x88]);
  });

  it("空串得到空数组", () => {
    expect(b64ToBytes("").length).toBe(0);
  });
});

describe("makeDecoder", () => {
  it("认识的标签直接用", () => {
    expect(makeDecoder("utf-8").encoding).toBe("utf-8");
  });

  it("非法标签退回 UTF-8，不让预览整个挂掉", () => {
    expect(makeDecoder("not-a-real-encoding").encoding).toBe("utf-8");
  });
});
