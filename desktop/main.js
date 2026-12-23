/*
 * Kinnect для компьютера (Electron) — день 8.
 * Подключён режим «сайт целиком / только плеер»:
 * - для плеера сайта в <webview> подставляется desktop/site-preload.js во все кадры страницы;
 * - главный процесс выбирает кадр с самым крупным видео (activeFrames) и передаёт события/команды между сайтом и окном Kinnect.
 */
"use strict";
const { app, BrowserWindow, Menu, shell, ipcMain, webContents, webFrameMain } = require("electron");
const path = require("path");
const pkg = require("../package.json");

const START_URL = process.env.LOZHA_URL || pkg.lozhaUrl;
const HOME = new URL(START_URL).host;

app.setName("Kinnect");
app.userAgentFallback = app.userAgentFallback.replace(/\s(?:Electron|Kinnect|Lozha)\/\S+/g, "");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

let win = null;
const activeFrames = new Map(); // guestId → { pid, rid, area, seen } — кадр с главным видео
const attachQueue = [];         // признак «это обычный встроенный браузер (не плеер)»
const browseGuests = new Set();

function createWindow(){
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 380, minHeight: 540,
    title: "Kinnect",
    backgroundColor: "#031F27",
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
    },
  });

  // Безопасная настройка каждого <webview>: обычный браузер (lozhaBrowse) или плеер сайта с site-preload.js
  win.webContents.on("will-attach-webview", (e, wp, params) => {
    if (!/^https?:\/\//i.test(params.src || "")) { e.preventDefault(); return; }
    delete wp.preloadURL;
    const isBrowse = /lozhaBrowse/.test(params.webpreferences || "") || !!wp.lozhaBrowse;
    attachQueue.push(isBrowse);
    if (isBrowse) {
      delete wp.preload;
      delete wp.lozhaBrowse;
      params.allowpopups = true;
      wp.disablePopups = false;
    } else {
      // скрипт синхронизации и режима «только плеер» внедряется в каждый кадр сайта (включая вложенные <iframe>)
      wp.preload = path.join(__dirname, "site-preload.js");
    }
    wp.nodeIntegration = false;
    wp.nodeIntegrationInSubFrames = !isBrowse; // Node.js сайту не даётся — только preload в subframes
    wp.contextIsolation = true;
    wp.sandbox = true;
    wp.webSecurity = true;
  });

  win.webContents.on("did-attach-webview", (_e, guest) => {
    if (attachQueue.shift()) browseGuests.add(guest.id);
  });

  win.once("ready-to-show", () => win.show());

  const external = url => {
    try {
      const h = new URL(url).host;
      return h !== HOME && !/\.firebaseapp\.com$/.test(h);
    } catch { return true; }
  };
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && external(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (/^https?:/.test(url) && external(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  win.webContents.on("did-fail-load", (_e, code, _desc, _url, isMain) => {
    if (!isMain || code === -3) return;
    win.loadFile(path.join(__dirname, "offline.html"));
  });

  win.loadURL(START_URL);

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === "darwin" ? [{ role: "appMenu" }] : []),
    {
      label: "Kinnect",
      submenu: [
        { label: "На главную", accelerator: "CmdOrCtrl+H", click: () => win.loadURL(START_URL) },
        { label: "Обновить", accelerator: "CmdOrCtrl+R", click: () => win.webContents.reload() },
        { type: "separator" },
        { label: "Во весь экран", accelerator: "F11", click: () => win.setFullScreen(!win.isFullScreen()) },
        { label: "Инструменты разработчика", accelerator: "CmdOrCtrl+Shift+I", click: () => win.webContents.toggleDevTools() },
        { type: "separator" },
        { role: "quit", label: "Выход" },
      ],
    },
    {
      label: "Правка",
      submenu: [
        { role: "undo", label: "Отменить" }, { role: "redo", label: "Повторить" },
        { type: "separator" },
        { role: "cut", label: "Вырезать" }, { role: "copy", label: "Копировать" },
        { role: "paste", label: "Вставить" }, { role: "selectAll", label: "Выделить всё" },
      ],
    },
  ]));
}

/* ---------- синхронизация и режим «только плеер» для сайтов в <webview> ---------- */
app.on("web-contents-created", (_e, wc) => {
  if (wc.getType() !== "webview") return;
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (browseGuests.has(wc.id) && /^https?:\/\//i.test(url) && disposition !== "new-window") {
      setImmediate(() => { if (!wc.isDestroyed()) wc.loadURL(url); });
    }
    return { action: "deny" };
  });
  wc.on("did-start-navigation", (_ev, _url, _inPlace, isMain) => { if (isMain) activeFrames.delete(wc.id); });
  wc.on("destroyed", () => { browseGuests.delete(wc.id); activeFrames.delete(wc.id); });
});

// Событие от site-preload.js из одного из кадров сайта → выбираем кадр с самым крупным видео
ipcMain.on("lozha-site", (e, json) => {
  const guest = e.sender;
  if (!guest || guest.getType() !== "webview" || !guest.hostWebContents) return;
  let m; try { m = JSON.parse(json); } catch { return; }
  const f = e.senderFrame; if (!f) return;
  const a = activeFrames.get(guest.id), now = Date.now(), area = Number(m.area) || 0;
  const same = a && a.pid === f.processId && a.rid === f.routingId;
  if (!same && a && !(area > a.area * 1.2 || now - a.seen > 3000)) return;
  activeFrames.set(guest.id, { pid: f.processId, rid: f.routingId, area, seen: now });
  guest.hostWebContents.send("lozha-site-event", guest.id, m);
});

// Команда из окна Kinnect (play / pause / seek / rate / focus) → в активный кадр сайта
ipcMain.on("lozha-site-cmd", (e, guestId, cmd) => {
  const guest = webContents.fromId(Number(guestId));
  if (!guest || guest.hostWebContents !== e.sender) return;
  const a = activeFrames.get(guest.id);
  if (!a) return;
  const f = webFrameMain.fromId(a.pid, a.rid);
  if (f) try { f.send("lozha-cmd", JSON.stringify(cmd)); } catch {}
});

ipcMain.on("lozha:retry", () => { if (win) win.loadURL(START_URL); });
ipcMain.on("lozha:focus", e => {
  if (win && e.sender === win.webContents) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}
