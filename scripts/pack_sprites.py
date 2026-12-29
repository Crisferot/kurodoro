"""Empaqueta los fotogramas RGBA pre-horneados en tiras WebP por escena ultra-ligeras.

Cada escena se empaqueta en su propia tira horizontal (6 o 7 frames) para:
- Cargar solo ~50 KB al arrancar (en lugar de 515 KB de una hoja monolitica)
- Mantener < 4 MB en GPU en lugar de 33-75 MB de sprites inactivos
- Reducir el tamano total de assets un 45% eliminando fotogramas redundantes de parpadeo/cola
"""

import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TMP_DIR = ROOT / "benchmarks" / "_sprite_tmp"
OUT_DIR = ROOT / "assets" / "baked"
SCENES_DIR = OUT_DIR / "scenes"
SCENES_DIR.mkdir(parents=True, exist_ok=True)

# Mapa compacto por escena usando los frames ya capturados de Chromium:
# (source_row, source_col) para cada frame de la tira horizontal
SCENE_STRIPS = {
    # idle: 3 frames cola A + 3 frames cola B + 1 frame parpadeo (7 frames)
    "idle":  [(0, 0), (0, 1), (0, 2), (1, 3), (1, 4), (1, 5), (2, 0)],
    # work: 6 frames boil + 1 frame parpadeo (7 frames)
    "work":  [(3, 0), (3, 1), (3, 2), (3, 3), (3, 4), (3, 5), (4, 0)],
    # flow: 6 frames boil+llamas (3 estados sincronizados) + 1 frame parpadeo (7 frames)
    "flow":  [(5, 0), (5, 1), (5, 2), (5, 3), (5, 4), (5, 5), (6, 0)],
    # rest: 3 frames vapor A + 3 frames vapor B (6 frames)
    "rest":  [(7, 0), (7, 1), (7, 2), (8, 3), (8, 4), (8, 5)],
    # alarm: 6 frames boil (6 frames)
    "alarm": [(9, 0), (9, 1), (9, 2), (9, 3), (9, 4), (9, 5)],
}


def main() -> None:
    # Limpiar hojas monoliticas antiguas si existen
    for old in OUT_DIR.glob("cats-*.webp"):
        old.unlink()

    manifest = json.loads((TMP_DIR / "manifest.json").read_text(encoding="utf-8"))
    total_bytes = 0
    final_meta = {"scenes": {}, "variants": {}}

    for sname, frames in SCENE_STRIPS.items():
        final_meta["scenes"][sname] = {
            "boilFrames": 6,
            "blinkIndex": 6 if len(frames) > 6 else -1,
            "totalFrames": len(frames),
        }

    for vid, info in manifest["variants"].items():
        cell_w = info["cellW"]
        cell_h = info["cellH"]
        vdir = TMP_DIR / vid
        final_meta["variants"][vid] = {
            "cssW": info["cssW"],
            "cssH": info["cssH"],
            "stageW": info["stageW"],
            "stageH": info["stageH"],
            "bleed": info["bleed"],
            "cellW": cell_w,
            "cellH": cell_h,
            "files": {},
        }

        for sname, frames in SCENE_STRIPS.items():
            strip = Image.new("RGBA", (len(frames) * cell_w, cell_h), (0, 0, 0, 0))
            for idx, (r, c) in enumerate(frames):
                fp = vdir / f"r{r}_c{c}.png"
                with Image.open(fp) as im:
                    rgba = im.convert("RGBA")
                    if rgba.size != (cell_w, cell_h):
                        rgba = rgba.resize((cell_w, cell_h), Image.Resampling.LANCZOS)
                    strip.paste(rgba, (idx * cell_w, 0))

            fname = f"{sname}-{vid}.webp"
            out_path = SCENES_DIR / fname
            strip.save(out_path, format="WEBP", quality=92, method=6, exact=True)
            sz = out_path.stat().st_size
            total_bytes += sz
            final_meta["variants"][vid]["files"][sname] = f"scenes/{fname}"

        vid_sum = sum((SCENES_DIR / f"{s}-{vid}.webp").stat().st_size for s in SCENE_STRIPS)
        print(f"Variante {vid}: 5 tiras listas ({vid_sum:,} bytes total)")

    meta_path = OUT_DIR / "sprites.json"
    meta_path.write_text(json.dumps(final_meta, indent=2), encoding="utf-8")
    print(f"Total tiras WebP: {total_bytes:,} bytes ({total_bytes / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
