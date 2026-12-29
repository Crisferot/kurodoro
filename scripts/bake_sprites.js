/**
 * Pre-hornea los 60 fotogramas exactos de los gatitos (5 escenas x variantes x 6 boil frames)
 * usando el motor SVG real de Chromium (feTurbulence + feDisplacementMap + chalk mask)
 * en spritesheets RGBA limpios a 2x HiDPI para eliminar el 100 % del coste de filtros en tiempo real.
 *
 * Grid fijo (10 filas x 6 columnas):
 *   Row 0: idle (cola A, ojos abiertos)
 *   Row 1: idle (cola B, ojos abiertos)
 *   Row 2: idle (cola A, parpadeo)
 *   Row 3: work (ojos abiertos)
 *   Row 4: work (parpadeo)
 *   Row 5: flow (ojos abiertos, llama col % 3)
 *   Row 6: flow (parpadeo, llama col % 3)
 *   Row 7: rest (vapor A)
 *   Row 8: rest (vapor B)
 *   Row 9: alarm
 *
 * Cols 0..5 = boil-0..boil-5 (full) o boil-mini-0..boil-mini-5 (mini).
 */

const { app, BrowserWindow } = require("electron");
const path = require("path");
const fs = require("fs");

const ROOT = path.resolve(__dirname, "..");
const SRC_HTML = path.join(ROOT, "index.html");
const TMP_DIR = path.join(ROOT, "benchmarks", "_sprite_tmp");
fs.mkdirSync(TMP_DIR, { recursive: true });
app.setPath("userData", path.join(ROOT, "benchmarks", "_userdata_bake"));

// Extrae el <svg class="cat-art"> original del index.html fuente (o backup si existe)
function extractOriginalCatSvg() {
  const backupPath = path.join(ROOT, "scripts", "cat_art_source.svg");
  if (fs.existsSync(backupPath)) {
    return fs.readFileSync(backupPath, "utf8");
  }
  const html = fs.readFileSync(SRC_HTML, "utf8");
  const match = html.match(/<svg class="cat-art"[\s\S]*?<\/svg>/);
  if (!match) {
    throw new Error("No se encontro <svg class=\"cat-art\"> en index.html");
  }
  fs.writeFileSync(backupPath, match[0], "utf8");
  return match[0];
}

const ROWS = [
  { name: "idle-a", scene: "scene-idle", tailA: true, blink: false },
  { name: "idle-b", scene: "scene-idle", tailA: false, blink: false },
  { name: "idle-blink", scene: "scene-idle", tailA: true, blink: true },
  { name: "work", scene: "scene-work", blink: false },
  { name: "work-blink", scene: "scene-work", blink: true },
  { name: "flow", scene: "scene-flow", blink: false },
  { name: "flow-blink", scene: "scene-flow", blink: true },
  { name: "rest-a", scene: "scene-rest", steamA: true },
  { name: "rest-b", scene: "scene-rest", steamA: false },
  { name: "alarm", scene: "scene-alarm" }
];

const VARIANTS = [
  { id: "full-light", dark: false, mini: false, cssW: 184, cssH: 142, bleed: 12, scale: 2 },
  { id: "full-dark", dark: true, mini: false, cssW: 184, cssH: 142, bleed: 12, scale: 2 },
  { id: "mini-light", dark: false, mini: true, cssW: 78, cssH: 66, bleed: 8, scale: 2 },
  { id: "mini-dark", dark: true, mini: true, cssW: 78, cssH: 66, bleed: 8, scale: 2 }
];

function buildRenderHtml(svgMarkup) {
  const chalkPath = "./source-assets/paper/chalk.png";
  const normalizedSvg = svgMarkup.replace(/\.\/assets\/paper\/chalk\.png/g, chalkPath);
  return `<!DOCTYPE html>
<html lang="es" data-dark="false">
<head>
  <meta charset="UTF-8">
  <style>
    :root {
      --paper: #F5F2EA;
      --ink: #161614;
      --yellow: #F5C836;
      --flame-red: #E04A26;
      --flame-orange: #F28627;
      --flame-gold: #F5C249;
      --cat-fill: #161614;
      --cat-stroke: #141412;
    }
    :root[data-dark="true"] {
      --paper: #1C1C1A;
      --ink: #F4F1E9;
      --yellow: #F7CE3E;
      --flame-red: #E6522C;
      --flame-orange: #F58F2E;
      --flame-gold: #F7CB52;
      --cat-fill: #0B0B0A;
      --cat-stroke: #F4F1E9;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: transparent !important;
    }
    #slot {
      display: flex;
      align-items: center;
      justify-content: center;
      background: transparent;
    }
    .cat-art {
      width: 100%;
      height: 100%;
      overflow: visible;
    }
    .cat-scene { display: none; }
    .cat-scene.is-visible { display: inline; }
  </style>
</head>
<body>
  <div id="slot">${normalizedSvg}</div>
</body>
</html>`;
}

async function bakeAll() {
  const svgMarkup = extractOriginalCatSvg();
  const renderHtmlPath = path.join(ROOT, "benchmarks", "_bake_stage.html");
  // Place render HTML inside ROOT so relative ./assets/paper/chalk.png resolves!
  const rootStagePath = path.join(ROOT, "_bake_stage_tmp.html");
  fs.writeFileSync(rootStagePath, buildRenderHtml(svgMarkup), "utf8");

  const win = new BrowserWindow({
    width: 400,
    height: 320,
    frame: false,
    transparent: true,
    hasShadow: false,
    backgroundColor: "#00000000",
    show: false,
    webPreferences: {
      offscreen: true,
      contextIsolation: false,
      nodeIntegration: false
    }
  });

  // Render via offscreen window at exact 2x device scale factor using CSS transform
  // Note: offscreen capturePage respects window DIP size x display scaleFactor; to get
  // exact deterministic pixel sizes independent of host DPI (150%), we render directly
  // at target pixel dimensions using CSS zoom/size and crop/resize cleanly in Python!
  const wc = win.webContents;
  await win.loadFile(rootStagePath);

  // Wait for chalk.png inside SVG pattern to finish decoding
  await wc.executeJavaScript(`
    new Promise(resolve => {
      const img = new Image();
      img.onload = () => setTimeout(resolve, 120);
      img.onerror = () => setTimeout(resolve, 120);
      img.src = "./assets/paper/chalk.png";
    });
  `);

  const manifest = { rows: ROWS.map(r => r.name), cols: 6, variants: {} };

  for (const v of VARIANTS) {
    const outerCssW = v.cssW + v.bleed * 2;
    const outerCssH = v.cssH + v.bleed * 2;
    const targetW = outerCssW * v.scale;
    const targetH = outerCssH * v.scale;
    const innerW = v.cssW * v.scale;
    const innerH = v.cssH * v.scale;
    win.setContentSize(targetW, targetH);

    await wc.executeJavaScript(`
      (() => {
        document.documentElement.dataset.dark = "${v.dark}";
        const slot = document.getElementById("slot");
        slot.style.width = "${targetW}px";
        slot.style.height = "${targetH}px";
        const svg = slot.querySelector("svg.cat-art");
        svg.style.width = "${innerW}px";
        svg.style.height = "${innerH}px";
      })();
    `);

    const vDir = path.join(TMP_DIR, v.id);
    fs.mkdirSync(vDir, { recursive: true });

    for (let rowIdx = 0; rowIdx < ROWS.length; rowIdx += 1) {
      const r = ROWS[rowIdx];
      for (let colIdx = 0; colIdx < 6; colIdx += 1) {
        const filterPrefix = v.mini ? "boil-mini" : "boil";
        const flameIdx = colIdx % 3;

        await wc.executeJavaScript(`
          (() => {
            document.querySelectorAll(".cat-scene").forEach(g => {
              g.classList.toggle("is-visible", g.id === "${r.scene}");
            });
            document.getElementById("boil-stage").setAttribute("filter", "url(#${filterPrefix}-${colIdx})");

            const tailA = document.getElementById("idle-tail-a");
            const tailB = document.getElementById("idle-tail-b");
            if (tailA && tailB) {
              tailA.style.display = ${r.tailA !== false} ? "inline" : "none";
              tailB.style.display = ${r.tailA !== false} ? "none" : "inline";
            }

            const stA = document.getElementById("rest-steam-a");
            const stB = document.getElementById("rest-steam-b");
            if (stA && stB) {
              stA.style.display = ${r.steamA !== false} ? "inline" : "none";
              stB.style.display = ${r.steamA !== false} ? "none" : "inline";
            }

            for (let i = 0; i < 3; i += 1) {
              const fl = document.getElementById("flow-flames-" + i);
              if (fl) fl.style.display = i === ${flameIdx} ? "inline" : "none";
            }

            const blink = ${Boolean(r.blink)};
            for (const p of ["idle", "work", "flow"]) {
              const op = document.getElementById(p + "-eyes-open");
              const bl = document.getElementById(p + "-eyes-blink");
              if (op && bl) {
                op.style.display = blink ? "none" : "inline";
                bl.style.display = blink ? "inline" : "none";
              }
            }
          })();
        `);

        // Wait 2 rAFs so Chromium rasterizes the new SVG filter frame
        await wc.executeJavaScript(`new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res)))`);
        const img = await wc.capturePage();
        const outPng = path.join(vDir, `r${rowIdx}_c${colIdx}.png`);
        fs.writeFileSync(outPng, img.toPNG());
      }
    }

    manifest.variants[v.id] = {
      cssW: outerCssW,
      cssH: outerCssH,
      stageW: v.cssW,
      stageH: v.cssH,
      bleed: v.bleed,
      cellW: targetW,
      cellH: targetH,
      cols: 6,
      rows: ROWS.length
    };
    console.log(`Capturados 60 frames para ${v.id} (${targetW}x${targetH})`);
  }

  fs.writeFileSync(path.join(TMP_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  try { fs.unlinkSync(rootStagePath); } catch (_) {}
  app.exit(0);
}

app.whenReady().then(bakeAll).catch(err => {
  console.error(err);
  app.exit(1);
});
