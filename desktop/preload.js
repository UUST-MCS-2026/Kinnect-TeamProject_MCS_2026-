/* Мост между настольной программой Electron и страницей Kinnect (день 6) */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("lozhaDesktop", {
  isDesktop: true,
  platform: process.platform,
  browse: true, // сообщает сайту, что доступен встроенный браузер на базе <webview>
  retry: () => ipcRenderer.send("lozha:retry"),
  focus: () => ipcRenderer.send("lozha:focus"),
});
