const { app, BrowserWindow, Tray, nativeImage, ipcMain, screen } = require("electron");
const path = require("path");
const fs = require("fs");

const ROOT = path.resolve(__dirname, "..");
const HTML_PATH = path.join(ROOT, "index.html");
const ASSETS_DIR = path.join(ROOT, "assets");

const label = process.env.BENCH_LABEL || "baseline";
const outDir = path.join(ROOT, "benchmarks", label);
fs.mkdirSync(outDir, { recursive: true });
const logPath = path.join(ROOT, "benchmarks", `${label}.log`);
function log(msg) {
  const line = `[${new Date().toISOString()}] ${msg}\n`;
  fs.appendFileSync(logPath, line);
}
fs.writeFileSync(logPath, "");
log("bench_runner starting");
app.setPath("userData", path.join(ROOT, "benchmarks", "_userdata_" + label));
setTimeout(() => {
  log("TIMEOUT after 35s");
  app.exit(2);
}, 35000);

const FULL_SIZE = { width: 356, height: 428 };
const MINI_SIZE = { width: 264, height: 112 };

let mainWindow = null;
let tray = null;
let currentMode = "full";
let ipcUpdateStatusCount = 0;
let ipcDragMoveCount = 0;

function dirStats(dir) {
  let totalBytes = 0;
  let fileCount = 0;
  const breakdown = {};
  function walk(d) {
    if (!fs.existsSync(d)) return;
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const st = fs.statSync(full);
        const rel = path.relative(ROOT, full).replace(/\\/g, "/");
        if (rel.endsWith(".ico") || rel.endsWith(".icns")) continue;
        totalBytes += st.size;
        fileCount += 1;
        breakdown[rel] = st.size;
      }
    }
  }
  walk(dir);
  return { totalBytes, fileCount, breakdown };
}

function dipSnapStep(scaleFactor) {
  const sf = Number(scaleFactor || 1);
  for (const step of [1, 2, 4, 5, 8]) {
    if (Math.abs(step * sf - Math.round(step * sf)) < 1e-4) return step;
  }
  return 2;
}

function clampToWorkArea(x, y, width, height) {
  const display = screen.getDisplayNearestPoint({
    x: Math.round(x + width / 2),
    y: Math.round(y + height / 2)
  });
  const wa = display.workArea;
  const step = dipSnapStep(display.scaleFactor);
  const minX = wa.x - 6;
  const minY = wa.y - 6;
  const maxX = Math.max(minX, wa.x + wa.width - width + 6);
  const maxY = Math.max(minY, wa.y + wa.height - height + 6);
  const rawX = Math.max(minX, Math.min(maxX, Math.round(x)));
  const rawY = Math.max(minY, Math.min(maxY, Math.round(y)));
  return {
    x: Math.round(rawX / step) * step,
    y: Math.round(rawY / step) * step
  };
}

function lockWindowBounds(x, y, size) {
  const clamped = clampToWorkArea(x, y, size.width, size.height);
  mainWindow.setMinimumSize(size.width, size.height);
  mainWindow.setMaximumSize(size.width, size.height);
  mainWindow.setBounds({ x: clamped.x, y: clamped.y, width: size.width, height: size.height }, false);
}

function applyWindowMode(mode) {
  const next = mode === "mini" ? "mini" : "full";
  const nextSize = next === "mini" ? MINI_SIZE : FULL_SIZE;
  const cur = mainWindow.getBounds();
  currentMode = next;
  mainWindow.setResizable(true);
  mainWindow.setMinimumSize(1, 1);
  mainWindow.setMaximumSize(4000, 4000);
  lockWindowBounds(cur.x, cur.y, nextSize);
  mainWindow.setResizable(false);
  return { ok: true, mode: currentMode };
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function mapCdpMetrics(list) {
  const obj = {};
  for (const m of list) obj[m.name] = m.value;
  return obj;
}

function summarizeAppMetrics() {
  const metrics = app.getAppMetrics();
  const byType = {};
  let totalCpu = 0;
  let totalWorkingSetKB = 0;
  let totalPrivateKB = 0;
  for (const m of metrics) {
    const cpu = m.cpu ? m.cpu.percentCPUUsage : 0;
    const ws = m.memory ? m.memory.workingSetSize : 0;
    const priv = m.memory && m.memory.privateBytes ? m.memory.privateBytes : 0;
    totalCpu += cpu;
    totalWorkingSetKB += ws;
    totalPrivateKB += priv;
    if (!byType[m.type]) byType[m.type] = { cpu: 0, workingSetMB: 0, count: 0 };
    byType[m.type].cpu += cpu;
    byType[m.type].workingSetMB += ws / 1024;
    byType[m.type].count += 1;
  }
  return {
    totalCpuPct: Number(totalCpu.toFixed(2)),
    totalWorkingSetMB: Number((totalWorkingSetKB / 1024).toFixed(2)),
    totalPrivateMB: Number((totalPrivateKB / 1024).toFixed(2)),
    byType
  };
}

ipcMain.handle("widget:set-mode", (_e, mode) => applyWindowMode(mode));
ipcMain.handle("widget:set-on-top", (_e, enabled) => ({ ok: true, onTop: Boolean(enabled) }));
ipcMain.handle("widget:hide-to-tray", () => ({ ok: true }));
ipcMain.on("widget:drag-start", () => {});
ipcMain.on("widget:drag-move", () => { ipcDragMoveCount += 1; });
ipcMain.on("widget:drag-end", () => {});
ipcMain.handle("widget:update-status", () => {
  ipcUpdateStatusCount += 1;
  return { ok: true };
});

async function runBenchmark() {
  log("app ready");
  const tAppReady = performance.now();
  const primary = screen.getPrimaryDisplay();
  const wa = primary.workArea;

  const tWinCreate = performance.now();
  mainWindow = new BrowserWindow({
    title: "Kurodoro",
    icon: path.join(ASSETS_DIR, "cat-work.png"),
    x: wa.x + wa.width - FULL_SIZE.width - 20,
    y: wa.y + wa.height - FULL_SIZE.height - 20,
    width: FULL_SIZE.width,
    height: FULL_SIZE.height,
    minWidth: FULL_SIZE.width,
    minHeight: FULL_SIZE.height,
    maxWidth: FULL_SIZE.width,
    maxHeight: FULL_SIZE.height,
    frame: false,
    thickFrame: false,
    transparent: true,
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(ROOT, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  const wc = mainWindow.webContents;

  let domReadyMs = 0;
  let didFinishLoadMs = 0;
  let firstPaintMs = 0;

  const loadedPromise = new Promise(resolve => {
    wc.once("dom-ready", () => { domReadyMs = performance.now() - tWinCreate; });
    wc.once("did-finish-load", () => {
      didFinishLoadMs = performance.now() - tWinCreate;
      resolve();
    });
  });

  mainWindow.loadFile(HTML_PATH);
  log("loadFile called, awaiting loadedPromise");
  await loadedPromise;
  log(`loadedPromise resolved: domReady=${domReadyMs.toFixed(1)} load=${didFinishLoadMs.toFixed(1)}`);

  wc.debugger.attach("1.3");
  await wc.debugger.sendCommand("Performance.enable");
  log("CDP Performance enabled");

  const paintTiming = await wc.executeJavaScript(`
    (async () => {
      if (document.fonts && document.fonts.ready) await document.fonts.ready;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const paints = performance.getEntriesByType("paint");
      const fp = paints.find(p => p.name === "first-paint");
      const fcp = paints.find(p => p.name === "first-contentful-paint");
      return {
        firstPaint: fp ? fp.startTime : null,
        firstContentfulPaint: fcp ? fcp.startTime : null,
        domInteractive: performance.timing ? (performance.timing.domInteractive - performance.timing.navigationStart) : null
      };
    })();
  `);
  firstPaintMs = performance.now() - tWinCreate;
  log(`paintTiming done: ${JSON.stringify(paintTiming)}`);

  // Let warm-up settle briefly
  await sleep(700);
  log("capturing domStats");

  // Measure static DOM / SVG complexity
  const domStats = await wc.executeJavaScript(`
    (() => {
      const filters = document.querySelectorAll("filter").length;
      const turbulences = document.querySelectorAll("feTurbulence").length;
      const svgMasks = document.querySelectorAll("mask").length;
      const chalkSvgs = document.querySelectorAll(".chalk-svg").length;
      const paperLayers = document.querySelectorAll(".paper-layer").length;
      let totalMaskPixels = 0;
      document.querySelectorAll("mask").forEach(m => {
        const w = parseFloat(m.getAttribute("width") || "0");
        const h = parseFloat(m.getAttribute("height") || "0");
        if (w > 1 && h > 1) totalMaskPixels += w * h;
      });
      return {
        totalDomNodes: document.getElementsByTagName("*").length,
        svgFilters: filters,
        feTurbulenceCount: turbulences,
        svgMasks,
        chalkSvgs,
        paperLayers,
        totalMaskMegapixels: Number((totalMaskPixels / 1e6).toFixed(2))
      };
    })();
  `);

  // Capture baseline screenshots of key states
  async function captureState(name) {
    await sleep(220);
    const img = await wc.capturePage();
    fs.writeFileSync(path.join(outDir, `${name}.png`), img.toPNG());
    // Also verify corner alpha (BUG-003 check)
    const bmp = img.toBitmap();
    const sz = img.getSize();
    const px = (x, y) => {
      const idx = (y * sz.width + x) * 4;
      return bmp[idx + 3]; // BGRA alpha byte
    };
    return {
      width: sz.width,
      height: sz.height,
      cornerAlphas: [px(0, 0), px(sz.width - 1, 0), px(0, sz.height - 1), px(sz.width - 1, sz.height - 1)]
    };
  }

  const cornerIdle = await captureState("01-idle-light");
  log("captured 01-idle-light");

  // Switch to work (running) without auto-mini by toggling auto-mini off via DOM or clicking flow
  await wc.executeJavaScript(`
    document.getElementById("pomo-flow-btn").click();
  `);
  await captureState("02-flow-light");

  await wc.executeJavaScript(`
    document.getElementById("tok-dark").click();
  `);
  await captureState("03-flow-dark");

  await wc.executeJavaScript(`
    document.getElementById("tok-light").click();
    document.getElementById("pomo-skip-btn").click();
  `);
  await captureState("04-rest-light");

  await wc.executeJavaScript(`
    document.getElementById("pomo-skip-btn").click();
    document.getElementById("pomo-flow-btn").click();
  `);

  // --- LIVE 8-SECOND WORKLOAD BENCHMARK IN FLOW MODE (worst case: flames + timer + chalk boil) ---
  await sleep(400);

  // Install DOM mutation & getBoundingClientRect observer
  await wc.executeJavaScript(`
    (() => {
      window.__bench = {
        mutations: 0,
        childListAdded: 0,
        childListRemoved: 0,
        attrMutations: 0,
        rectCalls: 0,
        rafFrames: 0,
        rafSlowOver16ms: 0,
        rafMaxDeltaMs: 0,
        running: true
      };
      const origRect = Element.prototype.getBoundingClientRect;
      window.__origRect = origRect;
      Element.prototype.getBoundingClientRect = function(...args) {
        if (window.__bench && window.__bench.running) window.__bench.rectCalls += 1;
        return origRect.apply(this, args);
      };
      window.__benchMo = new MutationObserver(records => {
        if (!window.__bench || !window.__bench.running) return;
        for (const r of records) {
          window.__bench.mutations += 1;
          if (r.type === "childList") {
            window.__bench.childListAdded += r.addedNodes.length;
            window.__bench.childListRemoved += r.removedNodes.length;
          } else if (r.type === "attributes") {
            window.__bench.attrMutations += 1;
          }
        }
      });
      window.__benchMo.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        characterData: true
      });
      let lastRaf = performance.now();
      function trackRaf(now) {
        if (!window.__bench || !window.__bench.running) return;
        const dt = now - lastRaf;
        lastRaf = now;
        window.__bench.rafFrames += 1;
        if (dt > 20) window.__bench.rafSlowOver16ms += 1;
        if (dt > window.__bench.rafMaxDeltaMs) window.__bench.rafMaxDeltaMs = dt;
        requestAnimationFrame(trackRaf);
      }
      requestAnimationFrame(trackRaf);
    })();
  `);

  ipcUpdateStatusCount = 0;
  // Reset CPU counters by reading once
  app.getAppMetrics();
  const cdpBefore = mapCdpMetrics((await wc.debugger.sendCommand("Performance.getMetrics")).metrics);
  const tRunStart = performance.now();
  log("starting 8s live flow benchmark");

  const cpuSamples = [];
  const RUN_SECONDS = 8;
  for (let i = 0; i < RUN_SECONDS; i += 1) {
    await sleep(1000);
    cpuSamples.push(summarizeAppMetrics());
    log(`sample ${i + 1}/${RUN_SECONDS}: cpu=${cpuSamples[i].totalCpuPct}% mem=${cpuSamples[i].totalWorkingSetMB}MB`);
  }

  const elapsedSec = (performance.now() - tRunStart) / 1000;
  const cdpAfter = mapCdpMetrics((await wc.debugger.sendCommand("Performance.getMetrics")).metrics);
  const ipcStatusDuringRun = ipcUpdateStatusCount;

  const domActivity = await wc.executeJavaScript(`
    (() => {
      window.__bench.running = false;
      window.__benchMo.disconnect();
      Element.prototype.getBoundingClientRect = window.__origRect;
      return window.__bench;
    })();
  `);

  // --- MINI-WIDGET BENCHMARK & CAPTURE ---
  await wc.executeJavaScript(`document.getElementById("mode-toggle-btn").click();`);
  await sleep(300);
  const cornerMini = await captureState("05-mini-flow");

  // --- BUG-007 DPI DRAG DRIFT TEST (60 consecutive moves in mini & full) ---
  async function testDragDrift(expectedSize) {
    const startBounds = mainWindow.getBounds();
    let maxWDrift = 0;
    let maxHDrift = 0;
    const t0 = performance.now();
    for (let i = 1; i <= 60; i += 1) {
      const dx = (i % 2 === 0 ? 1 : -1) * ((i % 7) + 1);
      const dy = (i % 3 === 0 ? 1 : -1) * ((i % 5) + 1);
      lockWindowBounds(startBounds.x + dx, startBounds.y + dy, expectedSize);
      const b = mainWindow.getBounds();
      maxWDrift = Math.max(maxWDrift, Math.abs(b.width - expectedSize.width));
      maxHDrift = Math.max(maxHDrift, Math.abs(b.height - expectedSize.height));
    }
    const dragMs = performance.now() - t0;
    lockWindowBounds(startBounds.x, startBounds.y, expectedSize);
    return { maxWDrift, maxHDrift, total60MovesMs: Number(dragMs.toFixed(2)) };
  }

  const miniDrift = await testDragDrift(MINI_SIZE);
  applyWindowMode("full");
  await sleep(200);
  const fullDrift = await testDragDrift(FULL_SIZE);

  // Compute averages from CPU samples (drop first warm sample if >2)
  const validSamples = cpuSamples.slice(1);
  const avgCpu = validSamples.reduce((a, b) => a + b.totalCpuPct, 0) / validSamples.length;
  const avgGpuCpu = validSamples.reduce((a, b) => a + ((b.byType.GPU && b.byType.GPU.cpu) || 0), 0) / validSamples.length;
  const avgRendererCpu = validSamples.reduce((a, b) => a + ((b.byType.Tab && b.byType.Tab.cpu) || 0), 0) / validSamples.length;
  const avgMemMB = validSamples.reduce((a, b) => a + b.totalWorkingSetMB, 0) / validSamples.length;

  const assetsStat = dirStats(ASSETS_DIR);
  const htmlSize = fs.statSync(HTML_PATH).size;

  const report = {
    label,
    timestamp: new Date().toISOString(),
    platform: `${process.platform}-${process.arch}`,
    displayScaleFactor: primary.scaleFactor,
    payload: {
      htmlBytes: htmlSize,
      assetsBytes: assetsStat.totalBytes,
      totalAppPayloadKB: Number(((htmlSize + assetsStat.totalBytes) / 1024).toFixed(2)),
      assetFileCount: assetsStat.fileCount
    },
    startup: {
      domReadyMs: Number(domReadyMs.toFixed(2)),
      didFinishLoadMs: Number(didFinishLoadMs.toFixed(2)),
      firstPaintReadyMs: Number(firstPaintMs.toFixed(2)),
      rendererFirstPaintMs: paintTiming.firstPaint ? Number(paintTiming.firstPaint.toFixed(2)) : null,
      rendererFcpMs: paintTiming.firstContentfulPaint ? Number(paintTiming.firstContentfulPaint.toFixed(2)) : null
    },
    domComplexity: domStats,
    liveFlow8s: {
      elapsedSec: Number(elapsedSec.toFixed(2)),
      scriptDurationMsPerSec: Number((((cdpAfter.ScriptDuration - cdpBefore.ScriptDuration) * 1000) / elapsedSec).toFixed(3)),
      layoutDurationMsPerSec: Number((((cdpAfter.LayoutDuration - cdpBefore.LayoutDuration) * 1000) / elapsedSec).toFixed(3)),
      recalcStyleDurationMsPerSec: Number((((cdpAfter.RecalcStyleDuration - cdpBefore.RecalcStyleDuration) * 1000) / elapsedSec).toFixed(3)),
      taskDurationMsPerSec: Number((((cdpAfter.TaskDuration - cdpBefore.TaskDuration) * 1000) / elapsedSec).toFixed(3)),
      layoutCountPerSec: Number(((cdpAfter.LayoutCount - cdpBefore.LayoutCount) / elapsedSec).toFixed(2)),
      recalcStyleCountPerSec: Number(((cdpAfter.RecalcStyleCount - cdpBefore.RecalcStyleCount) / elapsedSec).toFixed(2)),
      domNodesEnd: cdpAfter.Nodes,
      jsHeapUsedMB: Number((cdpAfter.JSHeapUsedSize / (1024 * 1024)).toFixed(2)),
      domMutationsPerSec: Number((domActivity.mutations / elapsedSec).toFixed(2)),
      domNodesAddedPerSec: Number((domActivity.childListAdded / elapsedSec).toFixed(2)),
      domNodesRemovedPerSec: Number((domActivity.childListRemoved / elapsedSec).toFixed(2)),
      attrMutationsPerSec: Number((domActivity.attrMutations / elapsedSec).toFixed(2)),
      getBoundingClientRectPerSec: Number((domActivity.rectCalls / elapsedSec).toFixed(2)),
      ipcUpdateStatusPerSec: Number((ipcStatusDuringRun / elapsedSec).toFixed(2)),
      rafMaxFrameDeltaMs: Number(domActivity.rafMaxDeltaMs.toFixed(2)),
      rafSlowFramesOver20ms: domActivity.rafSlowOver16ms,
      avgTotalCpuPct: Number(avgCpu.toFixed(2)),
      avgGpuCpuPct: Number(avgGpuCpu.toFixed(2)),
      avgRendererCpuPct: Number(avgRendererCpu.toFixed(2)),
      avgWorkingSetMB: Number(avgMemMB.toFixed(2))
    },
    regressions: {
      fullCornerAlphas: cornerIdle.cornerAlphas,
      miniCornerAlphas: cornerMini.cornerAlphas,
      fullDragDrift: fullDrift,
      miniDragDrift: miniDrift
    }
  };

  fs.writeFileSync(path.join(ROOT, "benchmarks", `${label}.json`), JSON.stringify(report, null, 2));
  log("report written, exiting cleanly");
  console.log(JSON.stringify(report, null, 2));

  try { wc.debugger.detach(); } catch (_) {}
  app.exit(0);
}

app.whenReady().then(runBenchmark).catch(err => {
  log("ERROR: " + (err && err.stack ? err.stack : String(err)));
  console.error(err);
  app.exit(1);
});
