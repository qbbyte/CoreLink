import { describe, expect, it } from "vitest";

import { fmtSize, fmtSpeed, fmtTime } from "./format";

describe("fmtSize", () => {
  it("不足 1KB 时按字节取整输出", () => {
    expect(fmtSize(0)).toBe("0 B");
    expect(fmtSize(1)).toBe("1.0 B");
    expect(fmtSize(512)).toBe("512 B");
    expect(fmtSize(1023)).toBe("1023 B");
  });

  it("速率的浮点噪声被收敛掉", () => {
    expect(fmtSize(975.6815360470276)).toBe("976 B");
    expect(fmtSize(0.4)).toBe("0.4 B");
    expect(fmtSize(Number.NaN)).toBe("0 B");
  });

  it("逐级进位，KB/MB 保留一位、GB 保留两位", () => {
    expect(fmtSize(1024)).toBe("1.0 KB");
    expect(fmtSize(1536)).toBe("1.5 KB");
    expect(fmtSize(5 * 1024 * 1024)).toBe("5.0 MB");
    expect(fmtSize(1024 ** 3)).toBe("1.00 GB");
    expect(fmtSize(49.2 * 1024 ** 3)).toBe("49.20 GB");
  });
});

describe("fmtSpeed", () => {
  it("在大小后面接 /s", () => {
    expect(fmtSpeed(0)).toBe("0 B/s");
    expect(fmtSpeed(2048)).toBe("2.0 KB/s");
    expect(fmtSpeed(3.2 * 1024 * 1024)).toBe("3.2 MB/s");
  });
});

describe("fmtTime", () => {
  it("0 表示服务端没给时间，输出破折号", () => {
    expect(fmtTime(0)).toBe("—");
  });

  it("按本地时区格式化为 MM-DD HH:mm", () => {
    const secs = new Date(2026, 11, 9, 8, 5, 0).getTime() / 1000;
    expect(fmtTime(secs)).toBe("12-09 08:05");
  });

  it("月和日补零", () => {
    const secs = new Date(2026, 0, 3, 9, 7, 0).getTime() / 1000;
    expect(fmtTime(secs)).toBe("01-03 09:07");
  });
});
