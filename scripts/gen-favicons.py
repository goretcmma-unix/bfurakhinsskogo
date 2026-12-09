#!/usr/bin/env python3
"""Generate all favicon / PWA icon files for fond-urakhinskogo.ru.

Source of truth: scripts/assets/logo-master.png — the logo on a transparent
background, tightly cropped. It is rendered once from src/images/fondlogotip.svg
(1600 px tall) so this script only needs Pillow.

Rules encoded here:
  * the mark occupies LOGO_RATIO of the canvas, i.e. 13-15 % padding per side;
  * search engines / browsers / Android get a transparent background;
  * Apple touch icons get a solid white background (iOS paints transparency black).

Requires Pillow:  py -m pip install Pillow
Run from the repository root:  py scripts/gen-favicons.py
"""

from __future__ import annotations

import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src-site"
MASTER = ROOT / "scripts" / "assets" / "logo-master.png"
SOURCE_SVG = ROOT / "src" / "images" / "fondlogotip.svg"

# 80 % of the canvas -> 10 % padding on every side. This is the usual
# production balance: the mark stays large and legible in a 16 px browser tab,
# yet keeps a visible margin inside the circular crop used by search results.
LOGO_RATIO = 0.80
WHITE = (255, 255, 255, 255)

# Canonical reference set. Google wants a square icon whose side is a multiple
# of 48 (48/144/192); Yandex wants an exact 120x120 PNG plus SVG when possible.
TRANSPARENT_PNGS = {
    "favicon-48.png": 48,    # Google, browsers
    "favicon-120.png": 120,  # Yandex (direct PNG)
    "favicon-144.png": 144,  # Google, Windows tiles
    "favicon-192.png": 192,  # Google, Android/PWA
    "favicon-512.png": 512,  # Android/PWA manifest
    # Yandex Business / Yandex Maps organisation card: logo at least 190x190.
    "yandex-logo-190x190.png": 190,
}

# iOS and macOS render transparency as black, so the Apple icon gets a white plate.
APPLE_PNGS = {
    "favicon-180.png": 180,
}

# Yandex reads /favicon.ico and accepts exactly 16x16, 32x32 or 120x120.
# 120 px goes first so naive parsers pick the size Yandex recommends.
ICO_SIZES = [(120, 120), (48, 48), (32, 32), (16, 16)]

# Artboard of the source logo; used to build a square, padded SVG viewBox.
ARTBOARD_WIDTH = 527.11
ARTBOARD_HEIGHT = 554.99
SQUARE = max(ARTBOARD_WIDTH, ARTBOARD_HEIGHT)


def render_icon(master: Image.Image, size: int, background: tuple[int, int, int, int] | None = None) -> Image.Image:
    """Scale the mark to LOGO_RATIO of the canvas and center it."""
    height = max(1, round(size * LOGO_RATIO))
    width = max(1, round(height * master.width / master.height))
    mark = master.resize((width, height), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (size, size), background or (0, 0, 0, 0))
    canvas.alpha_composite(mark, ((size - width) // 2, (size - height) // 2))
    return canvas


def read_logo_elements() -> str:
    """Return only <path>/<circle> elements from the source logo SVG."""
    text = SOURCE_SVG.read_text(encoding="utf-8-sig")
    match = re.search(r"<svg\b[^>]*>(.*)</svg>", text, re.S)
    if not match:
        raise SystemExit(f"{SOURCE_SVG}: <svg> not found")
    body = re.sub(r"<defs\b.*?</defs>", "", match.group(1), flags=re.S)
    body = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    elements = re.findall(r"<(?:path|circle)\b[^>]*/>", body, re.S)
    if not elements:
        raise SystemExit(f"{SOURCE_SVG}: no <path>/<circle> elements found")
    cleaned = []
    for element in elements:
        element = re.sub(r"\s+class=\"[^\"]*\"", "", element)
        element = re.sub(r"\s+style=\"[^\"]*\"", "", element)
        cleaned.append("    " + element.strip())
    return "\n".join(cleaned)


def write_svg(path: Path, color: str, title: str) -> None:
    """Square SVG with the same padding as the raster icons, transparent."""
    elements = read_logo_elements()
    scale = LOGO_RATIO
    tx = (SQUARE - ARTBOARD_WIDTH * scale) / 2
    ty = (SQUARE - ARTBOARD_HEIGHT * scale) / 2
    svg = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SQUARE:g} {SQUARE:g}" '
        'role="img">\n'
        f"  <title>{title}</title>\n"
        f'  <g fill="{color}" transform="translate({tx:.2f} {ty:.2f}) scale({scale:g})">\n'
        f"{elements}\n"
        "  </g>\n"
        "</svg>\n"
    )
    path.write_text(svg, encoding="utf-8")
    print("wrote", path.relative_to(ROOT))


def put_ico_frame_first(path: Path, first: int) -> None:
    """Rewrite ICO directory so the `first` px frame is entry #0.

    Pillow stores ICO frames in ascending order. Yandex and naive parsers read
    the first frame, so the 120 px frame must come first. Rewriting only the
    16-byte directory entries keeps the image data offsets valid.
    """
    data = bytearray(path.read_bytes())
    count = int.from_bytes(data[4:6], "little")
    header = data[:6]
    entries = [bytes(data[6 + i * 16 : 6 + (i + 1) * 16]) for i in range(count)]

    def entry_size(entry: bytes) -> int:
        return 256 if entry[0] == 0 else entry[0]

    entries.sort(key=lambda entry: 0 if entry_size(entry) == first else 1)
    path.write_bytes(header + b"".join(entries) + data[6 + count * 16 :])


def main() -> None:
    master = Image.open(MASTER).convert("RGBA")
    if master.width < 512 or master.height < 512:
        raise SystemExit(f"{MASTER} must be at least 512 px, got {master.size}")

    for name, size in TRANSPARENT_PNGS.items():
        icon = render_icon(master, size)
        icon.save(SRC / name, format="PNG", optimize=True)
        print(f"wrote src-site/{name} ({size}x{size}, transparent)")

    for name, size in APPLE_PNGS.items():
        icon = render_icon(master, size, background=WHITE).convert("RGB")
        icon.save(SRC / name, format="PNG", optimize=True)
        print(f"wrote src-site/{name} ({size}x{size}, white)")

    # A multi-resolution .ico built from the padded 512 px canvas.
    icon = render_icon(master, 512)
    ico_path = SRC / "favicon.ico"
    icon.save(ico_path, format="ICO", sizes=ICO_SIZES)
    put_ico_frame_first(ico_path, first=120)
    print("wrote src-site/favicon.ico", [f"{w}x{h}" for w, h in ICO_SIZES], "(120 first)")

    write_svg(
        SRC / "favicon.svg",
        "#40DED8",
        "Благотворительный фонд Урахинского",
    )
    write_svg(
        SRC / "safari-pinned-tab.svg",
        "#000000",
        "Фонд Урахинского",
    )


if __name__ == "__main__":
    main()
