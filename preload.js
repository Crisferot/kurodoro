const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("gatitoBridge", {
  isNative: true,
  platform: process.platform,
  setMode: mode => ipcRenderer.invoke("widget:set-mode", mode),
  setOnTop: enabled => ipcRenderer.invoke("widget:set-on-top", enabled),
  hideToTray: () => ipcRenderer.invoke("widget:hide-to-tray"),
  dragStart: () => ipcRenderer.send("widget:drag-start"),
  dragMove: () => ipcRenderer.send("widget:drag-move"),
  dragEnd: () => ipcRenderer.send("widget:drag-end"),
  updateTrayStatus: (phase, clockText) =>
    ipcRenderer.invoke("widget:update-status", { phase, clockText }),
  onTrayAction: callback => {
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on("tray:action", handler);
    return () => ipcRenderer.removeListener("tray:action", handler);
  },
  onVisibilityChange: callback => {
    const handler = (_event, visible) => callback(Boolean(visible));
    ipcRenderer.on("widget:visibility", handler);
    return () => ipcRenderer.removeListener("widget:visibility", handler);
  }
});
