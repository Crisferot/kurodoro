"""Pre-hornea las 7 capas artesanales de papel algodon en 2 texturas WebP exactas (claro y oscuro).

Replica matematicamente la composicion CSS original de index.html:
- Base solid color: --paper (#F5F2EA claro / #1C1C1A oscuro)
- 7 capas alpha-over en orden exacto:
  1. pigment-shade (color --shade, opacity --o-pigment-shade)
  2. pigment-light (color #FFFFFF, opacity --o-pigment-light)
  3. fibre-shade   (color --shade, opacity --o-fibre-shade)
  4. fibre-light   (color #FFFFFF, opacity --o-fibre-light)
  5. speck         (color --speck con alpha propia)
  6. granule-shade (color --shade, opacity --o-granule-shade)
  7. granule-light (color #FFFFFF, opacity --o-granule-light)
"""

from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
PAPER_DIR = ROOT / "source-assets" / "paper"
OUT_DIR = ROOT / "assets" / "baked"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def composite_layer(base_rgba: Image.Image, mask_path: Path, color_rgb: tuple[int, int, int], opacity: float) -> Image.Image:
    mask_img = Image.open(mask_path).convert("RGBA")
    if mask_img.size != base_rgba.size:
        mask_img = mask_img.resize(base_rgba.size, Image.Resampling.LANCZOS)
    alpha = mask_img.getchannel("A")
    if opacity < 1.0:
        alpha = alpha.point(lambda a: int(round(a * opacity)))
    solid = Image.new("RGBA", base_rgba.size, (*color_rgb, 255))
    solid.putalpha(alpha)
    return Image.alpha_composite(base_rgba, solid)


def bake_theme(name: str, paper_rgb: tuple[int, int, int], shade_rgb: tuple[int, int, int],
               speck_rgba: tuple[int, int, int, float], opacities: dict[str, float]) -> None:
    size = (640, 860)
    canvas = Image.new("RGBA", size, (*paper_rgb, 255))

    layers = [
        ("pigment-shade.png", shade_rgb, opacities["pigment_shade"]),
        ("pigment-light.png", (255, 255, 255), opacities["pigment_light"]),
        ("fibre-shade.png", shade_rgb, opacities["fibre_shade"]),
        ("fibre-light.png", (255, 255, 255), opacities["fibre_light"]),
        ("speck.png", speck_rgba[:3], speck_rgba[3]),
        ("granule-shade.png", shade_rgb, opacities["granule_shade"]),
        ("granule-light.png", (255, 255, 255), opacities["granule_light"]),
    ]

    for filename, rgb, op in layers:
        canvas = composite_layer(canvas, PAPER_DIR / filename, rgb, op)

    rgb_final = canvas.convert("RGB")
    out_path = OUT_DIR / f"paper-{name}.webp"
    rgb_final.save(out_path, format="WEBP", quality=92, method=6)
    print(f"Generado {out_path.name}: {rgb_final.size} ({out_path.stat().st_size:,} bytes)")


def main() -> None:
    bake_theme(
        name="light",
        paper_rgb=(0xF5, 0xF2, 0xEA),
        shade_rgb=(0xA6, 0x9E, 0x8E),
        speck_rgba=(24, 24, 22, 0.22),
        opacities={
            "pigment_shade": 0.34,
            "pigment_light": 0.46,
            "fibre_shade": 0.24,
            "fibre_light": 0.34,
            "granule_shade": 0.28,
            "granule_light": 0.36,
        },
    )
    bake_theme(
        name="dark",
        paper_rgb=(0x1C, 0x1C, 0x1A),
        shade_rgb=(0x08, 0x08, 0x07),
        speck_rgba=(242, 239, 230, 0.14),
        opacities={
            "pigment_shade": 0.55,
            "pigment_light": 0.055,
            "fibre_shade": 0.36,
            "fibre_light": 0.055,
            "granule_shade": 0.34,
            "granule_light": 0.075,
        },
    )

    # Tambien pre-convertir chalk.png a alpha-mask ligero (64x64)
    chalk_src = Image.open(PAPER_DIR / "chalk.png").convert("L")
    chalk_rgba = Image.new("RGBA", chalk_src.size, (255, 255, 255, 255))
    chalk_rgba.putalpha(chalk_src)
    chalk_out = OUT_DIR / "chalk-alpha.png"
    chalk_rgba.save(chalk_out, optimize=True)
    print(f"Generado {chalk_out.name}: {chalk_rgba.size} ({chalk_out.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
