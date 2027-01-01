"""Renders the Chessfuly logo (deep violet tile, lavender line crown) into every icon file.

    python scripts/make-icons.py

Each size is drawn on its own (4x supersampled), so small icons get a thicker
line instead of a blurred copy of the large one. The SVG master is docs/logo.svg.
"""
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
    stroke_units = 7 if size >= 96 else 8.5 if size >= 48 else 11 if size >= 24 else 13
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
    frames[-1].save(icons + "icon.ico", sizes=[(s, s) for s in sizes], append_images=frames[:-1])
    render(256).save("public/chessfuly.png")
    render(64).save("public/favicon.png")
    print("icons written")


if __name__ == "__main__":
    main()
