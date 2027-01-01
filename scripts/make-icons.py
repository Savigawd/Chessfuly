"""Renders the Chessfuly logo (deep violet tile, lavender line crown) into every icon file.

    python scripts/make-icons.py

Each size is drawn on its own (4x supersampled), so small icons get a slightly
thicker line instead of a blurred copy of the large one. icon.ico stores 16-64 px as
classic 32-bit bitmaps (some Windows icon paths read nothing else) and 256 px as PNG. The SVG master is docs/logo.svg.
"""
import io
import struct

from PIL import Image, ImageDraw

TILE = (74, 53, 176)        # #4a35b0
CROWN = (226, 216, 255)     # #e2d8ff
# Crown outline in a 100-unit box centred on the tile (matches docs/logo.svg).
POINTS = [(-38, 18), (-34, -23), (-18, -2), (0, -34), (18, -2), (34, -23), (38, 18)]
BASE_Y = 34


def render(size: int, tile_margin: float = 0.0) -> Image.Image:
    ss = 4
    S = size * ss
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    # Tile with a diagonal light-to-dark shade.
    m = round(S * tile_margin)
    side = S - 2 * m
    n = 96  # the shade is a smooth ramp, so render it small and scale it up
    shade = Image.new("RGBA", (n, n))
    px = shade.load()
    for y in range(n):
        for x in range(n):
            t = (x + y) / (2 * (n - 1))
            # white 10% at the top-left blending to black 55% at the bottom-right
            a_w, a_b = 0.10 * (1 - t), 0.55 * t
            r, g, b = TILE
            r = r * (1 - a_w) + 255 * a_w
            g = g * (1 - a_w) + 255 * a_w
            b = b * (1 - a_w) + 255 * a_w
            px[x, y] = (round(r * (1 - a_b)), round(g * (1 - a_b)), round(b * (1 - a_b)), 255)
    shade = shade.resize((side, side), Image.BICUBIC)
    mask = Image.new("L", (side, side), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, side - 1, side - 1], radius=round(side * 0.225), fill=255)
    img.paste(shade, (m, m), mask)

    # Crown: thicker line at small sizes so it stays readable.
    scale = side / 100 * 0.75
    stroke_units = 7 if size >= 64 else 8 if size >= 40 else 9 if size >= 28 else 10 if size >= 20 else 11
    w = max(1, round(stroke_units * scale))
    cx = cy = S / 2
    pts = [(cx + x * scale, cy + y * scale) for x, y in POINTS]
    d = ImageDraw.Draw(img)
    d.line(pts + [pts[0]], fill=CROWN, width=w, joint="curve")
    r = w / 2
    for x, y in pts:  # round joins at every corner
        d.ellipse([x - r, y - r, x + r, y + r], fill=CROWN)
    by = cy + BASE_Y * scale
    x0, x1 = cx - 38 * scale, cx + 38 * scale
    d.line([(x0, by), (x1, by)], fill=CROWN, width=w)
    for x in (x0, x1):
        d.ellipse([x - r, by - r, x + r, by + r], fill=CROWN)
    return img.resize((size, size), Image.LANCZOS)


def write_ico(path: str, frames: list[Image.Image]) -> None:
    """ICO with BMP (DIB) entries below 256 px and a PNG entry at 256 px."""
    blobs = []
    for im in frames:
        w, h = im.size
        if w >= 256:
            buf = io.BytesIO()
            im.save(buf, "PNG")
            blobs.append(buf.getvalue())
            continue
        rgba = im.convert("RGBA")
        px = rgba.load()
        xor = bytearray()
        for y in range(h - 1, -1, -1):  # bottom-up rows, BGRA
            for x in range(w):
                r, g, b, a = px[x, y]
                xor += bytes((b, g, r, a))
        mask_row = ((w + 31) // 32) * 4
        and_mask = bytes(mask_row * h)  # alpha channel carries transparency
        header = struct.pack("<IiiHHIIiiII", 40, w, h * 2, 1, 32, 0, len(xor) + len(and_mask), 0, 0, 0, 0)
        blobs.append(header + bytes(xor) + and_mask)
    out = struct.pack("<HHH", 0, 1, len(frames))
    offset = 6 + 16 * len(frames)
    for im, blob in zip(frames, blobs):
        w = im.size[0]
        out += struct.pack("<BBBBHHII", 0 if w >= 256 else w, 0 if w >= 256 else w, 0, 0, 1, 32, len(blob), offset)
        offset += len(blob)
    with open(path, "wb") as f:
        f.write(out + b"".join(blobs))


def main() -> None:
    icons = "src-tauri/icons/"
    out = {
        "32x32.png": 32, "64x64.png": 64, "128x128.png": 128, "128x128@2x.png": 256, "icon.png": 512,
        "Square30x30Logo.png": 30, "Square44x44Logo.png": 44, "Square71x71Logo.png": 71, "Square89x89Logo.png": 89,
        "Square107x107Logo.png": 107, "Square142x142Logo.png": 142, "Square150x150Logo.png": 150,
        "Square284x284Logo.png": 284, "Square310x310Logo.png": 310, "StoreLogo.png": 50,
    }
    for name, size in out.items():
        render(size).save(icons + name)
    render(1024).save(icons + "source/chessfuly-1024.png")
    sizes = [16, 24, 32, 48, 64, 256]
    frames = [render(s) for s in sizes]
    write_ico(icons + "icon.ico", frames)
    render(256).save("public/chessfuly.png")
    render(64).save("public/favicon.png")
    print("icons written")


if __name__ == "__main__":
    main()
