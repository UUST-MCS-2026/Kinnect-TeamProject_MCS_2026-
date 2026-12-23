/*
 * Kinnect для компьютера (Electron) — день 6.
 * Встроенный браузер на базе <webview> для поиска видео, экран без интернета (offline.html)
 * и меню приложения. Подключение режима «сайт целиком» с синхронизацией добавится на дне 8.
 */
"use strict";
const { app, BrowserWindow, Menu, shell, ipcMain } = require("electron");
const path = require("path");
const pkg = require("../package.json");

const START_URL = process.env.LOZHA_URL || pkg.lozhaUrl;
const HOME = new URL(START_URL).host;

app.setName("Kinnect");
// Убираем упоминание Electron/Kinnect из User-Agent, чтобы видеосайты принимали окно за обычный Chrome
app.userAgentFallback = app.userAgentFallback.replace(/\s(?:Electron|Kinnect|Lozha)\/\S+/g, "");
// Разрешаем совместный запуск видео без дополнительного клика пользователя
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");

let win = null;
const attachQueue = [];   // признак встроенного браузера для подключаемых <webview>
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
      webviewTag: true, // включает <webview> для встроенного браузера
    },
  });

  // Жёсткая проверка безопасности каждого <webview> перед его созданием
  win.webContents.on("will-attach-webview", (e, wp, params) => {
    if (!/^https?:\/\//i.test(params.src || "")) { e.preventDefault(); return; }
    delete wp.preloadURL;
    const isBrowse = /lozhaBrowse/.test(params.webpreferences || "") || !!wp.lozhaBrowse;
    attachQueue.push(isBrowse);
    delete wp.preload;
    delete wp.lozhaBrowse;
    if (isBrowse) {
      params.allowpopups = true;
      wp.disablePopups = false;
    }
    wp.nodeIntegration = false;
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

// Внутри встроенного браузера ссылки «в новой вкладке» открываем в этом же окне, всплывающую рекламу блокируем
app.on("web-contents-created", (_e, wc) => {
  if (wc.getType() !== "webview") return;
  wc.setWindowOpenHandler(({ url, disposition }) => {
    if (browseGuests.has(wc.id) && /^https?:\/\//i.test(url) && disposition !== "new-window") {
      setImmediate(() => { if (!wc.isDestroyed()) wc.loadURL(url); });
    }
    return { action: "deny" };
  });
  wc.on("destroyed", () => browseGuests.delete(wc.id));
});

ipcMain.on("lozha:retry", () => { if (win) win.loadURL(START_URL); });
ipcMain.on("lozha:focus", e => {
  if (win && e.sender === win.webContents) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(createWindow);
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}
