#!/usr/bin/env python3
"""Generate all favicon / PWA icon files for fond-urakhinskogo.ru.

Source of truth: scripts/assets/logo-master.png — the logo on a transparent
background, tightly cropped. It is rendered once from src/images/fondlogotip.svg
(1600 px tall) so this script only needs Pillow.

Padding is set per consumer, because the search engines crop differently:
  * Google (favicon-48/144/180/192/512.png and favicon.svg) — GOOGLE_PADDING,
    21 % per side. Google draws the result icon as a 28x28 circle on a white
    plate, so the mark needs air inside the mask; it ends up at ~58 % of the
    canvas side and the circle never cuts it;
  * Yandex (favicon-120.png, 120x120 ICO frame, yandex-logo-190x190.png) —
    YANDEX_PADDING, 3 % per side. Yandex draws a 16x16 square without a plate
    and downscales the icon, so the mark must stay as large as possible
    (~94 % of the canvas) to read at that size;
  * browser-tab assets (favicon-16/32.png, ICO 16/32 frames) keep the old
    parameters: TAB_LOGO_RATIO, 0.98 (almost full-bleed);
  * everything is transparent except the Apple touch icon, which gets a solid
    white plate (iOS paints transparency black).

The padding numbers are the only inputs; the logo scale is derived from them
with logo_ratio(), so "padding = 3 %" always means 3 % of the canvas per side.

Requires Pillow:  py -m pip install Pillow
Run from the repository root:  py scripts/gen-favicons.py
"""

from __future__ import annotations

import io
import re
import struct
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src-site"
MASTER = ROOT / "scripts" / "assets" / "logo-master.png"
SOURCE_SVG = ROOT / "src" / "images" / "fondlogotip.svg"

def logo_ratio(padding: float) -> float:
    """Logo scale (fraction of the canvas) that leaves `padding` free per side."""
    return 1.0 - 2.0 * padding


# Browser tab: unchanged — the mark is almost full-bleed so it stays readable
# even at 16x16.
TAB_LOGO_RATIO = 0.98

# Google Search: icon is cropped to a 28x28 circle on white, so keep 21 % of the
# canvas free on each side (~58 % mark). This is the "air inside the mask" set.
GOOGLE_PADDING = 0.21
GOOGLE_LOGO_RATIO = logo_ratio(GOOGLE_PADDING)

# Yandex Search: icon is a 16x16 square without a plate, so the mark goes almost
# edge to edge — 3 % padding per side (~94 % mark).
YANDEX_PADDING = 0.03
YANDEX_LOGO_RATIO = logo_ratio(YANDEX_PADDING)

WHITE = (255, 255, 255, 255)

# Explicit browser-tab PNGs. Browsers take these before the ICO, and Yandex
# uses the 16x16 slot in the SERP, so they must exist as real files instead of
# only as ICO frames. Full-bleed, transparent (TAB_LOGO_RATIO in main()).
TAB_PNGS = {
    "favicon-16.png": 16,
    "favicon-32.png": 32,
}

# Canonical reference set. Google wants a square icon whose side is a multiple
# of 48 (48/144/192/512); Yandex wants an exact 120x120 PNG.
TRANSPARENT_PNGS = {
    "favicon-48.png": (48, GOOGLE_LOGO_RATIO),    # Google, browsers
    "favicon-120.png": (120, YANDEX_LOGO_RATIO),  # Yandex (direct PNG)
    "favicon-144.png": (144, GOOGLE_LOGO_RATIO),  # Google, Windows tiles
    "favicon-192.png": (192, GOOGLE_LOGO_RATIO),  # Google, Android/PWA
    "favicon-512.png": (512, GOOGLE_LOGO_RATIO),  # Android/PWA manifest
    # Yandex Business / Yandex Maps organisation card: logo at least 190x190.
    "yandex-logo-190x190.png": (190, YANDEX_LOGO_RATIO),
}

# iOS and macOS render transparency as black, so the Apple icon gets a white plate.
APPLE_PNGS = {
    "favicon-180.png": 180,
}

# Yandex reads /favicon.ico and accepts exactly 16x16, 32x32 or 120x120.
# 120 px goes first so naive parsers pick the size Yandex recommends, and it is
# drawn with the Yandex padding; 48 keeps the Google circle-safe padding.
ICO_FRAMES = [
    (120, YANDEX_LOGO_RATIO),
    (48, GOOGLE_LOGO_RATIO),
    (32, TAB_LOGO_RATIO),
    (16, TAB_LOGO_RATIO),
]

# Artboard of the source logo; used to build a square, padded SVG viewBox.
ARTBOARD_WIDTH = 527.11
ARTBOARD_HEIGHT = 554.99
SQUARE = max(ARTBOARD_WIDTH, ARTBOARD_HEIGHT)


def render_icon(
    master: Image.Image,
    size: int,
    ratio: float,
    background: tuple[int, int, int, int] | None = None,
) -> Image.Image:
    """Scale the mark to `ratio` of the canvas height and center it."""
    height = max(1, round(size * ratio))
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


def write_svg(path: Path, color: str, title: str, ratio: float) -> None:
    """Square SVG with the same padding as the raster icons, transparent."""
    elements = read_logo_elements()
    scale = ratio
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


def build_ico(path: Path, master: Image.Image, frames: list[tuple[int, float]]) -> None:
    """Write a multi-resolution .ico where every frame has its own logo scale.

    Pillow cannot render one .ico with different content per frame, so each
    frame is rendered and encoded separately, then the directory is stitched
    by hand. The output keeps the order of `frames` (120 px first for Yandex)
    and rewrites every entry's data offset to the new layout.
    """
    entries: list[bytes] = []
    blobs: list[bytes] = []
    offset = 6 + 16 * len(frames)

    for size, ratio in frames:
        icon = render_icon(master, size, ratio)
        buffer = io.BytesIO()
        icon.save(buffer, format="ICO", sizes=[(size, size)])
        data = buffer.getvalue()
        if int.from_bytes(data[4:6], "little") != 1:
            raise SystemExit(f"unexpected ICO payload for {size}px frame")

        entry = bytearray(data[6:22])
        blob = data[22:]
        entry[8:12] = struct.pack("<I", len(blob))   # bytes in resource
        entry[12:16] = struct.pack("<I", offset)     # absolute data offset
        entries.append(bytes(entry))
        blobs.append(blob)
        offset += len(blob)

    header = struct.pack("<HHH", 0, 1, len(frames))
    path.write_bytes(header + b"".join(entries) + b"".join(blobs))


def main() -> None:
    master = Image.open(MASTER).convert("RGBA")
    if master.width < 512 or master.height < 512:
        raise SystemExit(f"{MASTER} must be at least 512 px, got {master.size}")

    for name, size in TAB_PNGS.items():
        icon = render_icon(master, size, TAB_LOGO_RATIO)
        icon.save(SRC / name, format="PNG", optimize=True)
        print(f"wrote src-site/{name} ({size}x{size}, transparent, full-bleed)")

    for name, (size, ratio) in TRANSPARENT_PNGS.items():
        icon = render_icon(master, size, ratio)
        icon.save(SRC / name, format="PNG", optimize=True)
        print(f"wrote src-site/{name} ({size}x{size}, transparent, logo {ratio:.0%})")

    for name, size in APPLE_PNGS.items():
        icon = render_icon(master, size, GOOGLE_LOGO_RATIO, background=WHITE).convert("RGB")
        icon.save(SRC / name, format="PNG", optimize=True)
        print(f"wrote src-site/{name} ({size}x{size}, white, logo {GOOGLE_LOGO_RATIO:.0%})")

    # Tab frames (16/32) keep the old scale, the 120 frame is Yandex-sized and
    # the 48 frame keeps the Google circle-safe margin. 120 px stays first.
    ico_path = SRC / "favicon.ico"
    build_ico(ico_path, master, ICO_FRAMES)
    print("wrote src-site/favicon.ico", [f"{size}x{size}" for size, _ in ICO_FRAMES], "(120 first)")

    # Google prefers the vector when it is present, so the SVG gets the same
    # 21 % padding as the Google raster set. The file is kept on disk for direct
    # /favicon.svg requests and for consumers that pick it up by convention.
    write_svg(
        SRC / "favicon.svg",
        "#40DED8",
        "Благотворительный фонд Урахинского",
        ratio=GOOGLE_LOGO_RATIO,
    )
    write_svg(
        SRC / "safari-pinned-tab.svg",
        "#000000",
        "Фонд Урахинского",
        ratio=TAB_LOGO_RATIO,
    )


if __name__ == "__main__":
    main()
