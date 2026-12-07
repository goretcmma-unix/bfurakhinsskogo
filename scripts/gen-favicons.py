#!/usr/bin/env python3
"""Generate all favicon / PWA icon files for fond-urakhinskogo.ru.

Source of truth: src-site/android-chrome-512x512.png (square, transparent).
Requires Pillow:  py -m pip install Pillow
Run from the repository root:  py scripts/gen-favicons.py
"""

from __future__ import annotations

import re
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src-site"

MASTER = SRC / "android-chrome-512x512.png"

# Google requires a square icon and a size that is a multiple of 48.
# Yandex requires at least 120x120. Browsers use 16/32/48.
PNG_SIZES = {
    "favicon-16x16.png": 16,
    "favicon-32x32.png": 32,
    "favicon-48x48.png": 48,
    "favicon-96x96.png": 96,
    "favicon-120x120.png": 120,
    "favicon-144x144.png": 144,
    "apple-touch-icon-180x180.png": 180,
    "apple-touch-icon.png": 180,
    "android-chrome-192x192.png": 192,
}

ICO_SIZES = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]

# The original logo artboard. All paths live in this box.
ARTBOARD_WIDTH = 527.11
ARTBOARD_HEIGHT = 554.99
SQUARE = max(ARTBOARD_WIDTH, ARTBOARD_HEIGHT)
OFFSET_X = (SQUARE - ARTBOARD_WIDTH) / 2


def read_logo_elements() -> str:
    """Return only <path>/<circle> elements from the existing favicon.svg."""
    text = (SRC / "favicon.svg").read_text(encoding="utf-8-sig")
    match = re.search(r"<svg\b[^>]*>(.*)</svg>", text, re.S)
    if not match:
        raise SystemExit("src-site/favicon.svg: <svg> not found")
    body = re.sub(r"<defs\b.*?</defs>", "", match.group(1), flags=re.S)
    body = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    elements = re.findall(r"<(?:path|circle)\b[^>]*/>", body, re.S)
    if not elements:
        raise SystemExit("src-site/favicon.svg: no <path>/<circle> elements found")
    cleaned = []
    for element in elements:
        element = re.sub(r"\s+class=\"[^\"]*\"", "", element)
        element = re.sub(r"\s+style=\"[^\"]*\"", "", element)
        cleaned.append("    " + element.strip())
    return "\n".join(cleaned)


def write_svg(path: Path, color: str, title: str) -> None:
    elements = read_logo_elements()
    svg = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SQUARE:g} {SQUARE:g}" '
        'role="img">\n'
        f"  <title>{title}</title>\n"
        f'  <g fill="{color}" transform="translate({OFFSET_X:g} 0)">\n'
        f"{elements}\n"
        "  </g>\n"
        "</svg>\n"
    )
    path.write_text(svg, encoding="utf-8")
    print("wrote", path.relative_to(ROOT))


def main() -> None:
    master = Image.open(MASTER).convert("RGBA")
    if master.size != (512, 512):
        raise SystemExit(f"{MASTER} must be 512x512, got {master.size}")

    for name, size in PNG_SIZES.items():
        icon = master.resize((size, size), Image.Resampling.LANCZOS)
        icon.save(SRC / name, format="PNG", optimize=True)
        print(f"wrote src-site/{name} ({size}x{size})")

    # A multi-resolution .ico: Yandex reads the 128/256 frames, browsers 16/32/48.
    master.save(SRC / "favicon.ico", format="ICO", sizes=ICO_SIZES)
    print("wrote src-site/favicon.ico", ICO_SIZES)

    write_svg(
        SRC / "favicon.svg",
        "#40DED8",
        "Благотворительный фонд Урахинского",
    )
    write_svg(SRC / "safari-pinned-tab.svg", "#000000", "Фонд Урахинского")


if __name__ == "__main__":
    main()
