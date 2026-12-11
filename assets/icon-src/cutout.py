"""把应用图标四角的白色底抠成透明。

不能用「去白」：图标里的 `>_` 本身就是白的，判颜色会把主体一起删掉。
所以只从四个角做连通填充 —— 蓝块把内外隔开，白底被填掉，块内白色符号不动。
"""

from PIL import Image, ImageDraw
import numpy as np
from pathlib import Path

SRC = Path(__file__).with_name("icon-raw.png")
OUT = Path(__file__).with_name("icon.png")

im = Image.open(SRC).convert("RGBA")
w, h = im.size

# 从四角向里填充：容差给小一点，只吃纯白背景，不吃抗锯齿过渡带
for corner in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
    ImageDraw.floodfill(im, corner, (0, 0, 0, 0), thresh=18)

arr = np.array(im)
rgb = arr[..., :3].astype(np.int16)
alpha = arr[..., 3]

# 过渡带：原先是白、现在半透明且邻近透明的像素，把它按「白色占比」压暗，
# 否则缩到 32px 会在圆角外沿留一圈灰白毛边。
edge = (alpha > 0) & (alpha < 250)
near = np.zeros_like(edge)
near[1:-1, 1:-1] = (
    (alpha[:-2, 1:-1] < 60)
    | (alpha[2:, 1:-1] < 60)
    | (alpha[1:-1, :-2] < 60)
    | (alpha[1:-1, 2:] < 60)
)
rim = edge & near
if rim.any():
    a = alpha[rim].astype(np.float32) / 255.0
    # 反预乘：半透明像素原本是「蓝块 + 白底」的混合，去掉白底那一份
    src = rgb[rim].astype(np.float32)
    lifted = np.clip((src - (1 - a)[:, None] * 255.0) / np.maximum(a[:, None], 1e-3), 0, 255)
    arr[rim, :3] = lifted.astype(np.uint8)

out = Image.fromarray(arr, "RGBA")
out.save(OUT)
print("size", out.size, "mode", out.mode)
print("corner alpha", out.getpixel((2, 2))[3], "mid-left alpha", out.getpixel((2, h // 2))[3])
print("saved", OUT)
