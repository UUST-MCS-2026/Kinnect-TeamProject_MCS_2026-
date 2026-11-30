/*
 * Kinnect для компьютера (Electron) — заготовка.
 * Открывает сайт Kinnect в окне программы. Адрес — поле lozhaUrl в package.json,
 * для проверки своей версии: LOZHA_URL=http://localhost:5000 npm start
 * Встроенный браузер для сайтов с видео (<webview>) добавится позже (дни 6 и 8).
 */
const { app, BrowserWindow, shell } = require("electron");
const path = require("path");
const pkg = require("../package.json");

const START_URL = process.env.LOZHA_URL || pkg.lozhaUrl;
const HOME = new URL(START_URL).host;

function createWindow(){
  const win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 380, minHeight: 560,
    title: "Kinnect",
    backgroundColor: "#F7EEEC",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,   // страница не видит Node.js — так безопаснее
      nodeIntegration: false,
    },
  });
  win.loadURL(START_URL);

  // ссылки на другие сайты открываем в обычном браузере, а не в окне программы
  const external = url => { try { return new URL(url).host !== HOME && !/\.firebaseapp\.com$/.test(new URL(url).host); } catch { return true; } };
  win.webContents.setWindowOpenHandler(({ url }) => { if (external(url)) shell.openExternal(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (external(url)) { e.preventDefault(); shell.openExternal(url); } });
}

// вторую копию программы не запускаем — показываем уже открытое окно
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { const w = BrowserWindow.getAllWindows()[0]; if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });
  app.whenReady().then(createWindow);
  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}
