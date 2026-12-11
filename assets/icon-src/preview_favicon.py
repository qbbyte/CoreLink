"""把小尺寸 favicon 放大排成一行，检查 16px 下图形是否还能辨认。"""
from PIL import Image

ico = Image.open("public/favicon.ico")
row = Image.new("RGBA", (900, 380), (245, 247, 251, 255))
x = 20
for size, scale in ((16, 12), (32, 8), (48, 6), (64, 5)):
    img = Image.open("public/favicon.ico")
    img.size = (size, size)
    img = img.convert("RGBA")
    big = img.resize((size * scale, size * scale), Image.NEAREST)
    row.paste(big, (x, 20), big)
    x += size * scale + 24
row.save("assets/icon-src/favicon-preview.png")
print("sizes available:", ico.ico.sizes())
