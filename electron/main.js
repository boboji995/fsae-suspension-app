const { app, BrowserWindow, dialog, shell } = require("electron");
const path = require("path");
const https = require("https");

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
  createWindow();
  setTimeout(setupAutoUpdate, 3000);
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
