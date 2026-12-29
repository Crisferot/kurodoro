"""Genera iconos nitidos con antialiasing 4x de Kurodoro (PNG, ICO Windows y ICNS macOS)."""

import io
import struct
from pathlib import Path
from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parent / "assets"
ASSETS.mkdir(parents=True, exist_ok=True)


def draw_cat(phase: str, size: int = 128) -> Image.Image:
    hi = size * 4
    s = hi / 64.0
    img = Image.new("RGBA", (hi, hi), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    ink = (18, 18, 16, 255)
    paper = (245, 242, 234, 255)
    yellow = (246, 203, 56, 255)

    def pt(x: float, y: float) -> tuple[float, float]:
        return (x * s, y * s)

    def box(x1: float, y1: float, x2: float, y2: float) -> tuple[float, float, float, float]:
        return (x1 * s, y1 * s, x2 * s, y2 * s)

    if phase in ("work", "flow"):
        draw.polygon([pt(14, 29), pt(18, 7), pt(33, 17)], fill=ink)
        draw.polygon([pt(56, 29), pt(52, 7), pt(37, 17)], fill=ink)
        draw.rounded_rectangle(box(12, 14, 58, 56), radius=int(18 * s), fill=ink)

        ring_w = max(2, int(2.9 * s))
        draw.ellipse(box(20.0, 20.5, 32.5, 33.0), outline=yellow, width=ring_w)
        draw.ellipse(box(37.5, 21.0, 50.0, 33.5), outline=yellow, width=ring_w)

        laptop_poly = [pt(4.5, 37.5), pt(45.5, 36.8), pt(49.5, 58.0), pt(9.0, 58.0)]
        draw.polygon(laptop_poly, fill=paper)
        border_w = max(3, int(3.0 * s))
        for i in range(4):
            a = laptop_poly[i]
            b = laptop_poly[(i + 1) % 4]
            draw.line([a, b], fill=ink, width=border_w)
            r = border_w / 2.0
            draw.ellipse((a[0] - r, a[1] - r, a[0] + r, a[1] + r), fill=ink)

        cx, cy = 27.5, 46.8
        star = [
            pt(cx, cy - 5.2),
            pt(cx + 1.7, cy - 1.7),
            pt(cx + 5.2, cy),
            pt(cx + 1.7, cy + 1.7),
            pt(cx, cy + 5.2),
            pt(cx - 1.7, cy + 1.7),
            pt(cx - 5.2, cy),
            pt(cx - 1.7, cy - 1.7),
        ]
        draw.polygon(star, fill=ink)
    else:
        draw.polygon([pt(9, 34), pt(14, 11), pt(30, 21)], fill=ink)
        draw.polygon([pt(55, 34), pt(50, 11), pt(34, 21)], fill=ink)
        draw.rounded_rectangle(box(7, 19, 57, 57), radius=int(21 * s), fill=ink)

        if phase == "rest":
            draw.ellipse(box(13.5, 33, 29.5, 41.5), outline=yellow, width=max(2, int(2.8 * s)))
            draw.ellipse(box(34.5, 33, 50.5, 41.5), outline=yellow, width=max(2, int(2.8 * s)))
        else:
            draw.ellipse(box(13.5, 27.5, 29.5, 43.5), outline=yellow, width=max(2, int(3.2 * s)))
            draw.ellipse(box(34.5, 27.5, 50.5, 43.5), outline=yellow, width=max(2, int(3.2 * s)))

    return img.resize((size, size), Image.Resampling.LANCZOS)


def draw_macos_squircle_icon(size: int = 1024) -> Image.Image:
    """Icono macOS con tarjeta de papel redondeada y gatito centrado segun las guias de macOS."""
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    pad = int(round(size * 0.095))
    radius = int(round(size * 0.21))
    paper = (245, 242, 234, 255)
    ink = (22, 22, 20, 255)
    border_w = max(4, int(round(size * 0.018)))
    draw.rounded_rectangle(
        (pad, pad, size - pad, size - pad),
        radius=radius,
        fill=paper,
        outline=ink,
        width=border_w,
    )
    cat_size = int(round(size * 0.66))
    cat = draw_cat("work", cat_size)
    offset = (size - cat_size) // 2
    canvas.alpha_composite(cat, (offset, offset))
    return canvas


def write_icns(master_1024: Image.Image, out_path: Path) -> None:
    """Escribe un archivo Apple ICNS valido con chunks PNG modernos (16px a 1024px)."""
    specs = [
        (b"icp4", 16),
        (b"icp5", 32),
        (b"icp6", 64),
        (b"ic07", 128),
        (b"ic08", 256),
        (b"ic09", 512),
        (b"ic10", 1024),
        (b"ic11", 32),
        (b"ic12", 64),
        (b"ic13", 256),
        (b"ic14", 512),
    ]
    chunks = bytearray()
    for tag, px in specs:
        resized = master_1024 if px == master_1024.width else master_1024.resize((px, px), Image.Resampling.LANCZOS)
        buf = io.BytesIO()
        resized.save(buf, format="PNG", optimize=True)
        png_bytes = buf.getvalue()
        chunks.extend(tag)
        chunks.extend(struct.pack(">I", len(png_bytes) + 8))
        chunks.extend(png_bytes)

    header = b"icns" + struct.pack(">I", len(chunks) + 8)
    out_path.write_bytes(header + bytes(chunks))


def main() -> None:
    for phase in ("idle", "work", "flow", "rest"):
        img = draw_cat(phase, 128)
        img.save(ASSETS / f"cat-{phase}.png", optimize=True)

    ico = draw_cat("work", 256)
    ico.save(
        ASSETS / "cat-app.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )

    mac_master = draw_macos_squircle_icon(1024)
    write_icns(mac_master, ASSETS / "cat-app.icns")
    print("Iconos 4x AA (PNG + ICO + ICNS) generados en:", ASSETS)


if __name__ == "__main__":
    main()
