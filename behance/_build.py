#!/usr/bin/env python3
"""Build the Behance upload set from the case deck.

Behance shows project modules at max 1400 px wide, so the 1440x900 slides are
downscaled to 1400x875 with a light unsharp mask to keep the UI text crisp.
The project cover is exported separately at the size Behance asks for: 808x632.

Run from the repository root:  py behance/_build.py
"""

from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "behance"
SLIDES = ROOT / "figma-case" / "preview"

NAMES = {
    1: "01-cover",
    2: "02-context",
    3: "03-logic",
    4: "04-finances",
    5: "05-reports",
    6: "06-mobile-donate",
    7: "07-result",
}

MODULE_WIDTH = 1400
COVER_SIZE = (808, 632)


def save_jpeg(image: Image.Image, path: Path, quality: int) -> None:
    image.convert("RGB").save(
        path,
        format="JPEG",
        quality=quality,
        optimize=True,
        progressive=True,
        subsampling=0,
    )
    kb = path.stat().st_size // 1024
    print(f"wrote {path.relative_to(ROOT)} ({image.width}x{image.height}, {kb} KB)")


def main() -> None:
    cover_png = OUT / "cover-808x632.png"
    if not cover_png.exists():
        raise SystemExit(f"{cover_png} not found — render behance/cover.src.html first")

    cover = Image.open(cover_png)
    if cover.size != COVER_SIZE:
        raise SystemExit(f"cover must be {COVER_SIZE}, got {cover.size}")
    save_jpeg(cover, OUT / "cover-808x632.jpg", 92)

    for index, name in NAMES.items():
        source = SLIDES / f"slide-{index:02d}.png"
        if not source.exists():
            raise SystemExit(f"{source} not found — run figma-case/_audit.mjs first")
        image = Image.open(source).convert("RGB")
        height = round(MODULE_WIDTH * image.height / image.width)
        resized = image.resize((MODULE_WIDTH, height), Image.Resampling.LANCZOS)
        resized = resized.filter(ImageFilter.UnsharpMask(radius=0.8, percent=55, threshold=2))
        save_jpeg(resized, OUT / f"{name}.jpg", 90)


if __name__ == "__main__":
    main()
