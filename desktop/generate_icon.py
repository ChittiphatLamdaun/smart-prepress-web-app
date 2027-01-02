"""Generate multi-resolution Windows app icon (.ico & .png) for Smart Prepress Studio."""

from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ASSETS_DIR = Path(__file__).resolve().parent / "assets"
ICON_SIZES = [(16, 16), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]


def _load_bold_font(size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        r"C:\Windows\Fonts\segoeuib.ttf",
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\calibrib.ttf",
        r"C:\Windows\Fonts\tahomabd.ttf",
    ]
    for path in candidates:
        if Path(path).is_file():
            try:
                return ImageFont.truetype(path, size=size)
            except OSError:
                continue
    return ImageFont.load_default()


def generate_icons() -> tuple[Path, Path]:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    size = 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded sky-blue badge background
    pad = 24
    radius = 112
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=radius,
        fill=(2, 132, 199, 255),
    )

    # Subtle top sheen highlight blended via alpha_composite so alpha is preserved
    sheen_overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    sheen_draw = ImageDraw.Draw(sheen_overlay)
    sheen_draw.rounded_rectangle(
        [pad + 18, pad + 18, size - pad - 18, size // 2 + 12],
        radius=radius - 18,
        fill=(125, 211, 252, 54),
    )
    img = Image.alpha_composite(img, sheen_overlay)
    draw = ImageDraw.Draw(img)

    # Subtle inner border
    draw.rounded_rectangle(
        [pad + 6, pad + 6, size - pad - 6, size - pad - 6],
        radius=radius - 6,
        outline=(186, 230, 253, 180),
        width=6,
    )

    # 4 corner prepress registration marks (6mm dot motif)
    mark_color = (255, 255, 255, 220)
    mark_offset = 76
    mark_r = 14
    for mx, my in (
        (mark_offset, mark_offset),
        (size - mark_offset, mark_offset),
        (mark_offset, size - mark_offset),
        (size - mark_offset, size - mark_offset),
    ):
        draw.ellipse([mx - mark_r, my - mark_r, mx + mark_r, my + mark_r], fill=mark_color)

    # Crisp centered "SP" monogram
    font = _load_bold_font(220)
    text = "SP"
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    tx = (size - tw) / 2 - bbox[0]
    ty = (size - th) / 2 - bbox[1] - 8
    draw.text((tx + 4, ty + 8), text, font=font, fill=(12, 74, 110, 120))
    draw.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

    # Magenta die-cut hairline accent bar at bottom
    draw.rounded_rectangle(
        [156, size - 96, size - 156, size - 78],
        radius=9,
        fill=(244, 114, 182, 255),
    )

    png_path = ASSETS_DIR / "smart-prepress.png"
    ico_path = ASSETS_DIR / "smart-prepress.ico"

    img.resize((256, 256), Image.Resampling.LANCZOS).save(png_path, format="PNG")
    img.save(ico_path, format="ICO", sizes=ICON_SIZES)
    return ico_path, png_path


if __name__ == "__main__":
    ico, png = generate_icons()
    print(f"Generated icons: {ico} and {png}")
