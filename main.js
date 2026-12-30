const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain, screen } = require("electron");
const path = require("path");

const APP_TITLE = "Kurodoro";
const HTML_PATH = path.join(__dirname, "index.html");
const ASSETS_DIR = path.join(__dirname, "assets");
const IS_MAC = process.platform === "darwin";
const IS_WIN = process.platform === "win32";

app.setName(APP_TITLE);

// Reduce overhead de Chromium manteniendo la transparencia DWM intacta en Windows 11
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion,SpareRendererForSitePerProcess");

const FULL_SIZE = { width: 356, height: 428 };
const MINI_SIZE = { width: 264, height: 112 };
const EDGE_MARGIN = 14;

let mainWindow = null;
let tray = null;
let isQuitting = false;
let currentMode = "full";
let currentPhase = "idle";
let isAlwaysOnTop = true;
let dragOrigin = null;
let lastSnappedPos = null;
let lockedSizeKey = "";

const trayIconCache = new Map();

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

function activeFixedSize() {
  return currentMode === "mini" ? MINI_SIZE : FULL_SIZE;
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

function computeInitialBounds(size) {
  const primary = screen.getPrimaryDisplay().workArea;
  const defaultX = primary.x + primary.width - size.width - EDGE_MARGIN;
  const defaultY = primary.y + primary.height - size.height - EDGE_MARGIN;
  const pos = clampToWorkArea(defaultX, defaultY, size.width, size.height);
  return { x: pos.x, y: pos.y, width: size.width, height: size.height };
}

function lockWindowBounds(x, y, size, forceSizeLock = false) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const clamped = clampToWorkArea(x, y, size.width, size.height);
  const sizeKey = `${size.width}x${size.height}`;

  if (
    !forceSizeLock &&
    lockedSizeKey === sizeKey &&
    lastSnappedPos &&
    lastSnappedPos.x === clamped.x &&
    lastSnappedPos.y === clamped.y
  ) {
    return;
  }

  // Mantener min/max bloqueados + dimensiones fijas evita el bug de crecimiento por redondeo DPI (BUG-007)
  if (forceSizeLock || lockedSizeKey !== sizeKey) {
    mainWindow.setMinimumSize(size.width, size.height);
    mainWindow.setMaximumSize(size.width, size.height);
    lockedSizeKey = sizeKey;
  }

  mainWindow.setBounds(
    { x: clamped.x, y: clamped.y, width: size.width, height: size.height },
    false
  );
  lastSnappedPos = clamped;
}

function trayIconForPhase(phase) {
  const key = phase === "rest" ? "rest" : "work";
  if (trayIconCache.has(key)) return trayIconCache.get(key);
  const file = key === "rest" ? "cat-rest.png" : "cat-work.png";
  const source = nativeImage.createFromPath(path.join(ASSETS_DIR, file));
  let img;
  if (IS_MAC) {
    img = nativeImage.createEmpty();
    img.addRepresentation({
      scaleFactor: 1,
      width: 20,
      height: 20,
      buffer: source.resize({ width: 20, height: 20, quality: "best" }).toPNG()
    });
    img.addRepresentation({
      scaleFactor: 2,
      width: 40,
      height: 40,
      buffer: source.resize({ width: 40, height: 40, quality: "best" }).toPNG()
    });
  } else {
    img = source.resize({ width: 32, height: 32, quality: "best" });
  }
  trayIconCache.set(key, img);
  return img;
}

function sendTrayAction(action, extra = {}) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.webContents.send("tray:action", { action, ...extra });
}

function notifyRendererVisibility(visible) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send("widget:visibility", Boolean(visible));
}

function applyWindowMode(targetMode) {
  if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
  const next = targetMode === "mini" ? "mini" : "full";
  const prevSize = activeFixedSize();
  const nextSize = next === "mini" ? MINI_SIZE : FULL_SIZE;
  const cur = mainWindow.getBounds();
  const display = screen.getDisplayMatching(cur);
  const wa = display.workArea;

  const centerX = cur.x + prevSize.width / 2;
  const centerY = cur.y + prevSize.height / 2;
  const anchorRight = centerX > wa.x + wa.width / 2;
  const anchorBottom = centerY > wa.y + wa.height / 2;

  const targetX = anchorRight ? cur.x + (prevSize.width - nextSize.width) : cur.x;
  const targetY = anchorBottom ? cur.y + (prevSize.height - nextSize.height) : cur.y;

  currentMode = next;
  dragOrigin = null;
  lockedSizeKey = "";
  lastSnappedPos = null;

  mainWindow.setResizable(true);
  mainWindow.setMinimumSize(1, 1);
  mainWindow.setMaximumSize(4000, 4000);
  lockWindowBounds(targetX, targetY, nextSize, true);
  mainWindow.setResizable(false);
  rebuildTrayMenu();
  return { ok: true, mode: currentMode };
}

function isLoginAutoStartEnabled() {
  if (!app.isPackaged) return false;
  try {
    return Boolean(app.getLoginItemSettings().openAtLogin);
  } catch (_) {
    return false;
  }
}

function rebuildTrayMenu() {
  if (!tray) return;
  const template = [
    {
      label: mainWindow && mainWindow.isVisible() ? "Ocultar widget" : "Mostrar widget",
      click: () => toggleVisibility()
    },
    {
      label: "Empezar / Pausar",
      click: () => sendTrayAction("toggle-primary")
    },
    {
      label: "Pasar al descanso / enfoque",
      click: () => sendTrayAction("skip-phase")
    },
    {
      label: currentMode === "mini" ? "Expandir widget" : "Modo mini-widget",
      click: () => {
        const next = currentMode === "mini" ? "full" : "mini";
        if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
        applyWindowMode(next);
        sendTrayAction("set-mode", { mode: next });
      }
    },
    {
      label: "Siempre encima",
      type: "checkbox",
      checked: isAlwaysOnTop,
      click: menuItem => {
        isAlwaysOnTop = Boolean(menuItem.checked);
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.setAlwaysOnTop(isAlwaysOnTop, "floating");
        }
        sendTrayAction("set-on-top", { onTop: isAlwaysOnTop });
      }
    }
  ];

  if (app.isPackaged) {
    template.push({
      label: "Abrir al iniciar sesión",
      type: "checkbox",
      checked: isLoginAutoStartEnabled(),
      click: menuItem => {
        try {
          app.setLoginItemSettings({
            openAtLogin: Boolean(menuItem.checked),
            openAsHidden: false
          });
        } catch (_) {}
      }
    });
  }

  template.push(
    { type: "separator" },
    {
      label: "Salir",
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  );

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function toggleVisibility() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isVisible()) {
    mainWindow.hide();
  } else {
    mainWindow.show();
    mainWindow.focus();
  }
  rebuildTrayMenu();
}

function createWindow() {
  const bounds = computeInitialBounds(FULL_SIZE);
  lockedSizeKey = `${FULL_SIZE.width}x${FULL_SIZE.height}`;
  lastSnappedPos = { x: bounds.x, y: bounds.y };

  mainWindow = new BrowserWindow({
    title: APP_TITLE,
    icon: path.join(ASSETS_DIR, IS_WIN ? "cat-app.ico" : "cat-work.png"),
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    minWidth: bounds.width,
    minHeight: bounds.height,
    maxWidth: bounds.width,
    maxHeight: bounds.height,
    show: false,
    frame: false,
    thickFrame: false,
    transparent: true,
    hasShadow: false,
    roundedCorners: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: isAlwaysOnTop,
    backgroundColor: "#00000000",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      backgroundThrottling: true,
      v8CacheOptions: "bypassHeatCheck"
    }
  });

  mainWindow.setAlwaysOnTop(isAlwaysOnTop, "floating");
  if (IS_MAC) {
    mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  mainWindow.once("ready-to-show", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      notifyRendererVisibility(true);
    }
  });

  mainWindow.loadFile(HTML_PATH);

  mainWindow.on("show", () => notifyRendererVisibility(true));
  mainWindow.on("hide", () => notifyRendererVisibility(false));

  mainWindow.on("will-resize", e => {
    e.preventDefault();
  });

  mainWindow.on("close", e => {
    if (!isQuitting) {
      e.preventDefault();
      mainWindow.hide();
      rebuildTrayMenu();
    }
  });
}

function createTray() {
  // Pre-calentar ambos iconos en memoria (0 lecturas de disco posteriores)
  trayIconForPhase("work");
  trayIconForPhase("rest");
  tray = new Tray(trayIconForPhase("idle"));
  tray.setToolTip(APP_TITLE);
  if (!IS_MAC) {
    tray.on("click", () => toggleVisibility());
  }
  rebuildTrayMenu();
}

ipcMain.handle("widget:set-mode", (_event, mode) => applyWindowMode(mode));

ipcMain.handle("widget:set-on-top", (_event, enabled) => {
  isAlwaysOnTop = Boolean(enabled);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setAlwaysOnTop(isAlwaysOnTop, "floating");
  }
  rebuildTrayMenu();
  return { ok: true, onTop: isAlwaysOnTop };
});

ipcMain.handle("widget:hide-to-tray", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
    rebuildTrayMenu();
  }
  return { ok: true };
});

// Arrastre seguro en DIP desde proceso principal (inmune a BUG-007 y deduplicado por pixel fisico)
ipcMain.on("widget:drag-start", () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const bounds = mainWindow.getBounds();
  dragOrigin = {
    cursorX: cursor.x,
    cursorY: cursor.y,
    winX: bounds.x,
    winY: bounds.y
  };
});

ipcMain.on("widget:drag-move", () => {
  if (!dragOrigin || !mainWindow || mainWindow.isDestroyed()) return;
  const cursor = screen.getCursorScreenPoint();
  const dx = cursor.x - dragOrigin.cursorX;
  const dy = cursor.y - dragOrigin.cursorY;
  lockWindowBounds(dragOrigin.winX + dx, dragOrigin.winY + dy, activeFixedSize());
});

ipcMain.on("widget:drag-end", () => {
  dragOrigin = null;
});

ipcMain.handle("widget:update-status", (_event, { phase }) => {
  const nextPhase = String(phase || "idle");
  if (nextPhase !== currentPhase) {
    const prevIconKey = currentPhase === "rest" ? "rest" : "work";
    const nextIconKey = nextPhase === "rest" ? "rest" : "work";
    currentPhase = nextPhase;
    if (tray && prevIconKey !== nextIconKey) {
      tray.setImage(trayIconForPhase(nextPhase));
    }
  }
  return { ok: true };
});

app.on("before-quit", () => {
  isQuitting = true;
});

app.on("second-instance", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    rebuildTrayMenu();
  }
});

app.on("activate", () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    rebuildTrayMenu();
  }
});

app.whenReady().then(() => {
  if (IS_MAC && app.dock) {
    app.dock.hide();
  }
  createWindow();
  createTray();
});

app.on("window-all-closed", e => {
  if (!isQuitting) e.preventDefault();
});
