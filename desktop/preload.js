/* Мост между программой и страницей: по window.lozhaDesktop сайт узнаёт, что открыт в программе для компьютера */
const { contextBridge } = require("electron");
contextBridge.exposeInMainWorld("lozhaDesktop", { platform: process.platform });
