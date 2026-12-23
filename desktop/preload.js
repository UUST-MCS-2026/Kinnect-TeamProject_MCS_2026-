/* Мост между программой Electron и страницей Kinnect (день 8: встроенный браузер + синхронизация сайтов целиком) */
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("lozhaDesktop", {
  isDesktop: true,
  platform: process.platform,
  browse: true,
  retry: () => ipcRenderer.send("lozha:retry"),
  focus: () => ipcRenderer.send("lozha:focus"),
  site: {
    onEvent: cb => {
      const h = (_e, guestId, m) => cb(guestId, m);
      ipcRenderer.on("lozha-site-event", h);
      return () => ipcRenderer.removeListener("lozha-site-event", h);
    },
    cmd: (guestId, c) => ipcRenderer.send("lozha-site-cmd", guestId, c),
  },
});
