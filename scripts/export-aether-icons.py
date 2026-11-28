"""Render the Aether desktop and browser app icons from the same artwork."""

from pathlib import Path

from PIL import Image, ImageDraw


ROOT = Path(__file__).resolve().parents[1]
SIZE = 1024


def draw_icon(accent: str) -> Image.Image:
    icon = Image.new("RGBA", (SIZE, SIZE))
    draw = ImageDraw.Draw(icon)
    draw.rounded_rectangle(
        (44, 44, 980, 980), radius=224, fill="#151820", outline="#3e4352", width=12
    )
    draw.polygon(
        [(209, 735), (476, 251), (548, 251), (815, 735), (693, 735),
         (512, 397), (331, 735)],
        fill=accent,
    )
    draw.polygon([(412, 649), (612, 649), (661, 735), (363, 735)], fill="#8bd5c2")
    return icon


def save_png(icon: Image.Image, relative_path: str, size: int = SIZE) -> None:
    icon.resize((size, size), Image.Resampling.LANCZOS).save(ROOT / relative_path)


def save_ico(icon: Image.Image, relative_path: str) -> None:
    icon.save(ROOT / relative_path, sizes=[(size, size) for size in (16, 32, 48, 64, 128, 256)])


def export() -> None:
    for variant, accent, native_prefix, web_prefix in (
        ("prod", "#b6a9ff", "black", "t3-black"),
        ("dev", "#91acd9", "blueprint", "blueprint"),
    ):
        icon = draw_icon(accent)
        folder = f"assets/{variant}"
        for platform in ("macos", "universal"):
            save_png(icon, f"{folder}/{native_prefix}-{platform}-1024.png")
        save_ico(icon, f"{folder}/{web_prefix}-windows.ico")
        save_ico(icon, f"{folder}/{web_prefix}-web-favicon.ico")
        for name, size in (
            ("apple-touch-180", 180), ("icon-192x192", 192), ("icon-512x512", 512),
            ("favicon-16x16", 16), ("favicon-32x32", 32),
        ):
            save_png(icon, f"{folder}/{web_prefix}-web-{name}.png", size)

    icon = draw_icon("#b6a9ff")
    for name, size in (
        ("apple-touch-icon", 180), ("icon-192x192", 192), ("icon-512x512", 512),
        ("favicon-16x16", 16), ("favicon-32x32", 32),
    ):
        save_png(icon, f"apps/web/public/{name}.png", size)
    save_ico(icon, "apps/web/public/favicon.ico")


if __name__ == "__main__":
    export()
