const { app, BrowserWindow, dialog, shell, protocol } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");

/* 页面仍走 file://（保住既有 localStorage/IndexedDB 里的硬点与车架），
   但 Chromium 禁止 file:// 页面 fetch 本地文件，occt 的 .wasm 因此加载失败
   且 Emscripten abort 后 Promise 永不 settle，表现为选 STP 后毫无反应。
   故注册 app:// 协议只供 www 目录静态文件（主要是 vendor/*.wasm）fetch，
   带 CORS 头放行 file:// 页面的跨源读取。 */
protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png",
  ".ico": "image/x-icon", ".svg": "image/svg+xml", ".txt": "text/plain" };
function registerAppProtocol() {
  const wwwRoot = path.join(__dirname, "..", "www");
  protocol.handle("app", async (req) => {
    try {
      const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
      const file = path.normalize(path.join(wwwRoot, rel));
      if (!file.startsWith(wwwRoot + path.sep)) return new Response("forbidden", { status: 403 });
      const data = await fs.promises.readFile(file);
      return new Response(data, { headers: {
        "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
        "Access-Control-Allow-Origin": "*",
      } });
    } catch (e) {
      return new Response("not found: " + req.url, { status: 404,
        headers: { "Access-Control-Allow-Origin": "*" } });
    }
  });
}

const RELEASES_URL = "https://github.com/boboji995/fsae-suspension-app/releases/latest";
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false },
  });
  // platform=electron tells www/update-check.js to stay out of the way:
  // the desktop build handles updates natively below.
  mainWindow.loadFile(path.join(__dirname, "..", "www", "index.html"), {
    query: { platform: "electron" },
  });
  mainWindow.on("closed", () => { mainWindow = null; });
}

function cmpVer(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  }
  return 0;
}

// Portable build cannot self-update (electron-updater needs the NSIS
// install), so just check GitHub and offer the download page.
function checkPortableUpdate() {
  const req = https.get(
    "https://api.github.com/repos/boboji995/fsae-suspension-app/releases/latest",
    { headers: { "User-Agent": "FSAE-suspension-app" } },
    (res) => {
      let body = "";
      res.on("data", (c) => { body += c; });
      res.on("end", async () => {
        try {
          const rel = JSON.parse(body);
          if (!rel.tag_name || cmpVer(rel.tag_name, app.getVersion()) <= 0) return;
          const { response } = await dialog.showMessageBox(mainWindow, {
            type: "info",
            title: "发现新版本",
            message: `FSAE悬架App ${rel.tag_name} 已发布（当前 ${app.getVersion()}）`,
            detail: "免安装版不能自动更新，点「去下载」到发布页下载新版覆盖即可，硬点和配置不受影响。",
            buttons: ["去下载", "稍后"],
            defaultId: 0,
            cancelId: 1,
          });
          if (response === 0) shell.openExternal(rel.html_url || RELEASES_URL);
        } catch (e) { /* offline / no release yet: stay silent */ }
      });
    }
  );
  req.on("error", () => {});
  req.setTimeout(10000, () => req.destroy());
}

function setupAutoUpdate() {
  if (!app.isPackaged) return; // dev run: nothing to update
  if (process.env.PORTABLE_EXECUTABLE_DIR) { checkPortableUpdate(); return; }

  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (e) {
    checkPortableUpdate();
    return;
  }
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("update-available", async (info) => {
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "发现新版本",
      message: `FSAE悬架App ${info.version} 已发布（当前 ${app.getVersion()}）`,
      detail: "现在下载更新吗？下载在后台进行，不影响使用；硬点和配置保存在本机，不受更新影响。",
      buttons: ["下载更新", "稍后"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) autoUpdater.downloadUpdate().catch(() => {});
  });

  autoUpdater.on("download-progress", (p) => {
    if (mainWindow) mainWindow.setProgressBar(Math.min(1, (p.percent || 0) / 100));
  });

  autoUpdater.on("update-downloaded", async (info) => {
    if (mainWindow) mainWindow.setProgressBar(-1);
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "更新已下载",
      message: `新版本 ${info.version} 已下载完成`,
      detail: "立即重启安装，还是等下次退出时自动安装？",
      buttons: ["立即重启安装", "下次退出时安装"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });

  autoUpdater.on("error", () => {
    if (mainWindow) mainWindow.setProgressBar(-1);
    // No release yet / offline: never bother the user with update errors.
  });

  autoUpdater.checkForUpdates().catch(() => {});
}

app.whenReady().then(() => {
  registerAppProtocol();
  createWindow();
  setTimeout(setupAutoUpdate, 3000);
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
