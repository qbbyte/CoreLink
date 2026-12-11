import { describe, expect, it } from "vitest";

import { brandTint, hasBrandGlyph, readableBrand } from "./osBadge";
import { OS_BRANDS, OS_GLYPHS, slugOf } from "./osGlyphs";

/** WCAG 相对亮度 */
function luminance(hex: string): number {
  const v = hex.replace("#", "");
  const c = [0, 2, 4].map((i) => {
    const s = parseInt(v.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const DARK_BG = "#1a1b26";
const LIGHT_BG = "#ffffff";

describe("系统图标的品牌配色", () => {
  it("每个有字形的 slug 都有品牌色", () => {
    for (const slug of Object.keys(OS_GLYPHS)) {
      expect(OS_BRANDS[slug], slug).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it("distro 与族都能查到 slug", () => {
    expect(slugOf("rocky", "redhat")).toBe("rockylinux");
    expect(slugOf("", "debian")).toBe("debian");
    expect(slugOf("nixos", "linux")).toBe("nixos");
    expect(slugOf("plan9", "unknown")).toBe("");
  });

  it("纯黑品牌色在深色主题上会被抬亮", () => {
    const dark = readableBrand("#000000", true);
    const light = readableBrand("#000000", false);
    expect(luminance(dark)).toBeGreaterThan(luminance(light));
    expect(contrast(dark, DARK_BG)).toBeGreaterThan(3);
  });

  it("过亮的品牌色在浅色主题上会被压暗", () => {
    // Linux 的黄 #FCC624 直接铺白底几乎看不见
    const c = readableBrand("#FCC624", false);
    expect(luminance(c)).toBeLessThan(luminance("#FCC624"));
    expect(contrast(c, LIGHT_BG)).toBeGreaterThan(2.2);
  });

  it("全部品牌色在四套主题上都过最低对比度", () => {
    for (const hex of Object.values(OS_BRANDS)) {
      expect(contrast(readableBrand(hex, false), LIGHT_BG), `${hex} light`).toBeGreaterThan(2.2);
      expect(contrast(readableBrand(hex, true), DARK_BG), `${hex} dark`).toBeGreaterThan(2.2);
    }
  });

  it("没探测出系统的行不给品牌色", () => {
    expect(brandTint("", "", false)).toBeNull();
    expect(hasBrandGlyph("", "")).toBe(false);
    expect(brandTint("ubuntu", "ubuntu", false)).toMatch(/^#[0-9a-f]{6}$/i);
  });
});
