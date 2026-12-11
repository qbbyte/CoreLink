"""生成 Web favicon。

大尺寸用 icon-clean.png 的原设计；小尺寸（<=64）用重绘版——原图缩到 16px 时
`>_` 线条不足 1px，浏览器标签页看上去只剩一块蓝方块，所以单独把线条加粗、
图形放大，保证 16px 下仍能看出 `>` 与 `_`。

重跑：python assets\\icon-src\\make_favicon.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets" / "icon-src" / "icon-clean.png"
OUT = ROOT / "public"

BG = (47, 107, 255, 255)      # #2F6BFF
BG_TOP = (74, 127, 255, 255)  # 顶部稍亮，保留一点立体感
FG = (255, 255, 255, 255)
S = 2048                      # 超采样画布


def rounded(draw: ImageDraw.ImageDraw, box, radius: int, fill) -> None:
    draw.rounded_rectangle(box, radius=radius, fill=fill)


def stroke(draw: ImageDraw.ImageDraw, points, width: int) -> None:
    """圆头折线：Pillow 的 line 没有端点圆角，手动补圆。"""
    draw.line(points, fill=FG, width=width, joint="curve")
    r = width / 2
    for x, y in points:
        draw.ellipse([x - r, y - r, x + r, y + r], fill=FG)


def draw_small_icon(size: int) -> Image.Image:
    """小尺寸专用：图形放大、线条加粗，边界留 8% 呼吸位。"""
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    # 竖直渐变底
    grad = Image.new("RGBA", (1, S), (0, 0, 0, 0))
    for y in range(S):
        t = y / (S - 1)
        grad.putpixel(
            (0, y),
            tuple(round(BG_TOP[i] + (BG[i] - BG_TOP[i]) * t) for i in range(4)),
        )
    grad = grad.resize((S, S))

    mask = Image.new("L", (S, S), 0)
    rounded(ImageDraw.Draw(mask), (0, 0, S - 1, S - 1), int(S * 0.235), 255)
    img.paste(grad, (0, 0), mask)

    d = ImageDraw.Draw(img)
    w = int(S * 0.116)              # 线宽 ≈ 11.6%，16px 下约 1.9px
    left, right = S * 0.255, S * 0.545
    top, bottom = S * 0.285, S * 0.735
    # `>` 折线
    stroke(d, [(left, top), (right, S * 0.5), (left, bottom)], w)
    # `_`
    stroke(d, [(S * 0.585, bottom), (S * 0.80, bottom)], w)

    return img.resize((size, size), Image.LANCZOS)


def draw_big_icon(size: int) -> Image.Image:
    return Image.open(SRC).convert("RGBA").resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    draw_small_icon(64).save(OUT / "favicon.png", optimize=True)
    small = draw_small_icon(256)
    small.save(
        OUT / "favicon.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    # 触屏图标尺寸大，用原设计
    draw_big_icon(180).save(OUT / "apple-touch-icon.png", optimize=True)

    for name in ("favicon.png", "favicon.ico", "apple-touch-icon.png"):
        print(f"{name}: {(OUT / name).stat().st_size // 1024} KB")


if __name__ == "__main__":
    main()
