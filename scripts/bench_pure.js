/**
 * Benchmark limpio antes vs despues sin loop rAF artificial de 60 fps.
 * Mide el coste REAL de ejecucion de Kurodoro (en modo Flow activo 8 s)
 * tanto para la version original como para la version optimizada.
 */

const { app, BrowserWindow, ipcMain, screen } = require("electron");
const path = require("path");
const fs = require("fs");

const ROOT = path.resolve(__dirname, "..");
const MODE = process.env.PURE_MODE || "optimized"; // "baseline" | "optimized"
const HTML_PATH = MODE === "baseline"
  ? path.join(ROOT, "_baseline_tmp.html")
  : path.join(ROOT, "index.html");

app.setPath("userData", path.join(ROOT, "benchmarks", "_userdata_pure_" + MODE));

const FULL_SIZE = { width: 356, height: 428 };
let ipcStatusCount = 0;

ipcMain.handle("widget:set-mode", () => ({ ok: true }));
ipcMain.handle("widget:set-on-top", () => ({ ok: true }));
ipcMain.handle("widget:hide-to-tray", () => ({ ok: true }));
ipcMain.on("widget:drag-start", () => {});
ipcMain.on("widget:drag-move", () => {});
ipcMain.on("widget:drag-end", () => {});
ipcMain.handle("widget:update-status", () => {
  ipcStatusCount += 1;
  return { ok: true };
});

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function mapMetrics(list) {
  const out = {};
  for (const m of list) out[m.name] = m.value;
  return out;
}

function sampleCpuMem() {
  const list = app.getAppMetrics();
  let totalCpu = 0;
  let gpuCpu = 0;
  let rendererCpu = 0;
  let privKB = 0;
  for (const m of list) {
    const c = m.cpu ? m.cpu.percentCPUUsage : 0;
    totalCpu += c;
    if (m.type === "GPU") gpuCpu += c;
    if (m.type === "Tab") rendererCpu += c;
    privKB += (m.memory && (m.memory.privateBytes || m.memory.workingSetSize)) || 0;
  }
  return { totalCpu, gpuCpu, rendererCpu, privMB: privKB / 1024 };
}

async function run() {
  if (MODE === "baseline") {
    // Apuntar ./assets/paper/ a ./source-assets/paper/ en la copia temporal de baseline para que rinda identico al original
    const orig = fs.readFileSync(path.join(ROOT, "benchmarks", "index.original.html"), "utf8")
      .replace(/\.\/assets\/paper\//g, "./source-assets/paper/");
    fs.writeFileSync(HTML_PATH, orig, "utf8");
  }

  const wa = screen.getPrimaryDisplay().workArea;
  const tCreate = performance.now();

  const win = new BrowserWindow({
    title: "Kurodoro",
    x: wa.x + wa.width - FULL_SIZE.width - 20,
    y: wa.y + wa.height - FULL_SIZE.height - 20,
    width: FULL_SIZE.width,
    height: FULL_SIZE.height,
    frame: false,
    thickFrame: false,
    transparent: true,
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(ROOT, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false
    }
  });

  const wc = win.webContents;
  let domReadyMs = 0;
  let loadMs = 0;
  const loaded = new Promise(res => {
    wc.once("dom-ready", () => { domReadyMs = performance.now() - tCreate; });
    wc.once("did-finish-load", () => { loadMs = performance.now() - tCreate; res(); });
  });
  win.loadFile(HTML_PATH);
  await loaded;

  wc.debugger.attach("1.3");
  await wc.debugger.sendCommand("Performance.enable");

  await sleep(600);
  // Activar modo Flow (peor caso: llamas + temporizador + marcos tiza)
  await wc.executeJavaScript(`document.getElementById("pomo-flow-btn").click();`);
  await sleep(400);

  // Instrumentacion pasiva (sin ningun rAF loop!)
  await wc.executeJavaScript(`
    (() => {
      window.__p = { mutations: 0, attrMut: 0, nodesAdd: 0, rectCalls: 0 };
      const origR = Element.prototype.getBoundingClientRect;
      window.__origR = origR;
      Element.prototype.getBoundingClientRect = function(...a) {
        window.__p.rectCalls += 1;
        return origR.apply(this, a);
      };
      window.__mo = new MutationObserver(rs => {
        for (const r of rs) {
          window.__p.mutations += 1;
          if (r.type === "attributes") window.__p.attrMut += 1;
          if (r.type === "childList") window.__p.nodesAdd += r.addedNodes.length;
        }
      });
      window.__mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    })();
  `);

  ipcStatusCount = 0;
  app.getAppMetrics(); // warm reset
  const c0 = mapMetrics((await wc.debugger.sendCommand("Performance.getMetrics")).metrics);
  const t0 = performance.now();

  const samples = [];
  for (let i = 0; i < 8; i += 1) {
    await sleep(1000);
    samples.push(sampleCpuMem());
  }

  const dtSec = (performance.now() - t0) / 1000;
  const c1 = mapMetrics((await wc.debugger.sendCommand("Performance.getMetrics")).metrics);
  const ipcCount = ipcStatusCount;

  const domStats = await wc.executeJavaScript(`
    (() => {
      window.__mo.disconnect();
      Element.prototype.getBoundingClientRect = window.__origR;
      return window.__p;
    })();
  `);

  const valid = samples.slice(1);
  const avg = fn => Number((valid.reduce((a, b) => a + fn(b), 0) / valid.length).toFixed(3));

  const res = {
    mode: MODE,
    startupDomReadyMs: Number(domReadyMs.toFixed(2)),
    startupLoadMs: Number(loadMs.toFixed(2)),
    elapsedSec: Number(dtSec.toFixed(2)),
    scriptMsPerSec: Number((((c1.ScriptDuration - c0.ScriptDuration) * 1000) / dtSec).toFixed(4)),
    layoutMsPerSec: Number((((c1.LayoutDuration - c0.LayoutDuration) * 1000) / dtSec).toFixed(4)),
    recalcStyleMsPerSec: Number((((c1.RecalcStyleDuration - c0.RecalcStyleDuration) * 1000) / dtSec).toFixed(4)),
    taskMsPerSec: Number((((c1.TaskDuration - c0.TaskDuration) * 1000) / dtSec).toFixed(4)),
    layoutCountPerSec: Number(((c1.LayoutCount - c0.LayoutCount) / dtSec).toFixed(3)),
    recalcStyleCountPerSec: Number(((c1.RecalcStyleCount - c0.RecalcStyleCount) / dtSec).toFixed(3)),
    domMutationsPerSec: Number((domStats.mutations / dtSec).toFixed(2)),
    attrMutationsPerSec: Number((domStats.attrMut / dtSec).toFixed(2)),
    domNodesAddedPerSec: Number((domStats.nodesAdd / dtSec).toFixed(2)),
    reflowRectCallsPerSec: Number((domStats.rectCalls / dtSec).toFixed(2)),
    ipcStatusCallsPerSec: Number((ipcCount / dtSec).toFixed(2)),
    domNodes: c1.Nodes,
    jsHeapMB: Number((c1.JSHeapUsedSize / 1048576).toFixed(2)),
    avgTotalCpuPct: avg(s => s.totalCpu),
    avgGpuCpuPct: avg(s => s.gpuCpu),
    avgRendererCpuPct: avg(s => s.rendererCpu)
  };

  // Medicion extra: CPU en segundo plano (oculto en bandeja durante 4 s)
  win.hide();
  wc.send("widget:visibility", false);
  await sleep(400);
  app.getAppMetrics();
  const h0 = mapMetrics((await wc.debugger.sendCommand("Performance.getMetrics")).metrics);
  const ht0 = performance.now();
  const hSamples = [];
  for (let i = 0; i < 4; i += 1) {
    await sleep(1000);
    hSamples.push(sampleCpuMem());
  }
  const hSec = (performance.now() - ht0) / 1000;
  const h1 = mapMetrics((await wc.debugger.sendCommand("Performance.getMetrics")).metrics);
  res.hiddenTaskMsPerSec = Number((((h1.TaskDuration - h0.TaskDuration) * 1000) / hSec).toFixed(4));
  res.hiddenScriptMsPerSec = Number((((h1.ScriptDuration - h0.ScriptDuration) * 1000) / hSec).toFixed(4));
  res.hiddenAvgCpuPct = Number((hSamples.slice(1).reduce((a, b) => a + b.totalCpu, 0) / 3).toFixed(3));

  fs.writeFileSync(path.join(ROOT, "benchmarks", `pure-${MODE}.json`), JSON.stringify(res, null, 2));
  if (MODE === "baseline") {
    try { fs.unlinkSync(HTML_PATH); } catch (_) {}
  }
  try { wc.debugger.detach(); } catch (_) {}
  app.exit(0);
}

app.whenReady().then(run).catch(err => {
  console.error(err);
  app.exit(1);
});
