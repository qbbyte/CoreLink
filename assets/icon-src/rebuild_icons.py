"""从透明母图重建整套桌面图标，产出比 `tauri icon` 更小、且缩放链一致的版本。

tauri 生成的 icon.icns 未做 PNG 优化（1024 那张就 750KB），这里自己组装 ICNS 容器：
文件头 `icns` + 总长度，随后每个块是 type(4) + length(4) + body，body 直接放 PNG。
"""

import io
import struct
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SRC = Path(__file__).with_name("icon.png")  # 1536 RGBA 透明母图
OUT = Path(__file__).resolve().parents[2] / "src-tauri" / "icons"

raw = Image.open(SRC).convert("RGBA")

# 生成图在蓝色面上带细微噪点，直接缩放出 512/1024 会让每张 PNG 撑到几百 KB，
# 屏幕上还显得"脏"。这里只对非符号的蓝色区域做一次轻模糊，符号与外形保持不变。
arr = np.asarray(raw).astype(np.float32)
alpha = arr[..., 3]
white = (arr[..., :3].min(axis=2) > 205) & (alpha > 128)
soft = np.asarray(raw.filter(ImageFilter.GaussianBlur(4))).astype(np.float32)
keep = np.where(white[..., None], arr, soft)
master = Image.fromarray(np.clip(keep, 0, 255).astype(np.uint8), "RGBA")
master.save(Path(__file__).with_name("icon-clean.png"))


def render(size: int) -> Image.Image:
    return master.resize((size, size), Image.LANCZOS)


def png_bytes(im: Image.Image) -> bytes:
    buf = io.BytesIO()
    im.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


# --- 单个 PNG ---
plain = {
    "32x32.png": 32,
    "64x64.png": 64,
    "128x128.png": 128,
    "128x128@2x.png": 256,
    "256x256.png": 256,
    "icon.png": 512,
    "StoreLogo.png": 50,
}
# Windows Store 磁贴
square = {
    "Square30x30Logo.png": 30,
    "Square44x44Logo.png": 44,
    "Square71x71Logo.png": 71,
    "Square89x89Logo.png": 89,
    "Square107x107Logo.png": 107,
    "Square142x142Logo.png": 142,
    "Square150x150Logo.png": 150,
    "Square284x284Logo.png": 284,
    "Square310x310Logo.png": 310,
}

for name, px in {**plain, **square}.items():
    render(px).save(OUT / name, optimize=True)

# --- ICO（多尺寸，PNG 压缩） ---
render(256).save(
    OUT / "icon.ico",
    format="ICO",
    sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
)

# --- ICNS ---
icns_blocks = [
    ("ic11", 32),    # 16@2x
    ("ic12", 64),    # 32@2x
    ("ic07", 128),
    ("ic13", 256),   # 128@2x
    ("ic08", 256),
    ("ic14", 512),   # 256@2x
    ("ic09", 512),
    ("ic10", 1024),
]
body = bytearray()
for typ, px in icns_blocks:
    payload = png_bytes(render(px))
    body += typ.encode("ascii") + struct.pack(">I", len(payload) + 8) + payload
icns = b"icns" + struct.pack(">I", len(body) + 8) + bytes(body)
(OUT / "icon.icns").write_bytes(icns)

total = sum(p.stat().st_size for p in OUT.glob("*") if p.is_file())
print(f"done: {len(list(OUT.glob('*')))} 个文件，合计 {total/1024:.0f} KB")
for p in sorted(OUT.glob("*"), key=lambda x: -x.stat().st_size)[:4]:
    print(f"  {p.name} {p.stat().st_size/1024:.0f} KB")

back = Image.open(OUT / "icon.icns")
print("icns 回读", back.size)
