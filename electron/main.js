const { app, BrowserWindow, dialog, shell, protocol, ipcMain } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");

/* 产品名改为 FSAE悬架后，userData 仍指向旧目录，保住已存硬点/车架不丢 */
try { app.setPath("userData", path.join(app.getPath("appData"), "FSAE悬架App")); } catch (e) {}

/* ---- 存档文件（v1.4.0）：localStorage 之外的第二份落盘 ----
   历史丢失链：旧版 deleteAppDataOnUninstall=true 时自动更新的卸载步会清
   AppData；productName 改名（FSAE悬架App→FSAE悬架）又换 userData 目录。
   现在 userData 钉死旧目录 + 存档 JSON 落盘 + 旧目录迁移扫描，三重保险。
   存档只含硬点/参数/改名/整车参数等小键，车架网格仍在 IndexedDB。 */
const ARCHIVE_NAME = "fsae-archive-v1.json";
function archiveCandidates() {
  const dirs = [];
  try { dirs.push(app.getPath("userData")); } catch (e) {}
  try {
    const base = app.getPath("appData");
    for (const n of ["FSAE悬架App", "FSAE悬架", "fsae-suspension-app", "FSAE悬架设计"]) {
      const d = path.join(base, n);
      if (!dirs.includes(d)) dirs.push(d);
    }
  } catch (e) {}
  return dirs.map((d) => path.join(d, ARCHIVE_NAME));
}
function readArchive() {
  let best = null;
  for (const f of archiveCandidates()) {
    try {
      const st = fs.statSync(f);
      if (!best || st.mtimeMs > best.mtimeMs) best = { f, mtimeMs: st.mtimeMs };
    } catch (e) {}
  }
  if (!best) return null;
  try { return fs.readFileSync(best.f, "utf8"); } catch (e) { return null; }
}
function writeArchive(json) {
  if (!json || json.length > 5 * 1024 * 1024) return;
  try { JSON.parse(json); } catch (e) { return; }
  const target = archiveCandidates()[0];
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try { fs.copyFileSync(target, target + ".bak"); } catch (e) {}
    const tmp = target + ".tmp";
    fs.writeFileSync(tmp, json, "utf8");
    fs.renameSync(tmp, target);
  } catch (e) { console.warn("archive write failed:", e && e.message); }
}
ipcMain.on("fsae-archive-read", (e) => { e.returnValue = readArchive(); });
ipcMain.on("fsae-archive-write", (_e, json) => writeArchive(json));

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

/* Canvas 2D 车架网格靠 GPU 光栅化才流畅（网页版 Chrome 默认开，Electron 需显式开） */
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");
app.commandLine.appendSwitch("ignore-gpu-blocklist");

const RELEASES_URL = "https://github.com/boboji995/fsae-suspension-app/releases/latest";
let mainWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, "preload.js") },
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
let portablePromptedTag = null;
function checkPortableUpdate() {
  return new Promise((resolve) => {
  const req = https.get(
    "https://api.github.com/repos/boboji995/fsae-suspension-app/releases/latest",
    { headers: { "User-Agent": "FSAE-suspension-app" } },
    (res) => {
      if (res.statusCode < 200 || res.statusCode >= 300) { res.resume(); resolve(false); return; }
      let body = "";
      res.on("data", (c) => { body += c; });
      res.on("end", async () => {
        try {
          const rel = JSON.parse(body);
          if (!rel.tag_name || cmpVer(rel.tag_name, app.getVersion()) <= 0) { resolve(true); return; }
          if (portablePromptedTag === rel.tag_name) { resolve(true); return; } // 周期复查不重复弹窗
          portablePromptedTag = rel.tag_name;
          const { response } = await dialog.showMessageBox(mainWindow, {
            type: "info",
            title: "发现新版本",
            message: `FSAE悬架 ${rel.tag_name} 已发布（当前 ${app.getVersion()}）`,
            detail: "免安装版不能自动更新，点「去下载」到发布页下载新版覆盖即可，硬点和配置不受影响。",
            buttons: ["去下载", "稍后"],
            defaultId: 0,
            cancelId: 1,
          });
          if (response === 0) shell.openExternal(rel.html_url || RELEASES_URL);
          resolve(true);
        } catch (e) { resolve(false); }
      });
    }
  );
  req.on("error", () => resolve(false));
  req.setTimeout(10000, () => { req.destroy(); resolve(false); });
  });
}

// 检查调度：启动立即查；失败短间隔重试（15s→30s→60s→120s 封顶），
// 成功后每 10 分钟复查。GitHub latest 本身的缓存延迟 App 侧控制不了，
// 能做的是不人为等待、失败尽快重试。
function scheduleChecks(checkOnce) {
  let failStreak = 0;
  let lastCheckAt = 0;
  let timer = null;
  let inFlight = false;
  async function run() {
    if (inFlight) return; // 焦点补查与定时检查不重叠跑
    inFlight = true;
    lastCheckAt = Date.now();
    let ok = false;
    try { ok = await checkOnce(); } catch (e) { ok = false; }
    inFlight = false;
    failStreak = ok ? 0 : failStreak + 1;
    const delay = ok ? 10 * 60 * 1000 : Math.min(15 * 2 ** (failStreak - 1), 120) * 1000;
    clearTimeout(timer);
    timer = setTimeout(run, delay);
  }
  run(); // 立即检查，不等
  // 窗口重新获得焦点且距上次检查超 60s 时补查一次
  if (mainWindow) mainWindow.on("focus", () => {
    if (Date.now() - lastCheckAt > 60 * 1000) { clearTimeout(timer); run(); }
  });
}

function setupAutoUpdate() {
  if (!app.isPackaged) return; // dev run: nothing to update
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    scheduleChecks(checkPortableUpdate);
    return;
  }

  let autoUpdater;
  try {
    ({ autoUpdater } = require("electron-updater"));
  } catch (e) {
    scheduleChecks(checkPortableUpdate);
    return;
  }
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  // 只有用户点了「下载更新」之后，进度/失败才弹窗；启动检查阶段的
  // 离线/无 Release 仍静默。旧版把下载 404 也静默吞掉，表现为点了没后续。
  let userDownloading = false;
  let baseTitle = null;
  function setDownloadTitle(text) {
    if (!mainWindow) return;
    if (baseTitle === null) baseTitle = mainWindow.getTitle();
    mainWindow.setTitle(text ? `${baseTitle} · ${text}` : baseTitle);
  }
  async function startDownload() {
    userDownloading = true;
    setDownloadTitle("正在下载更新 0%");
    try {
      await autoUpdater.downloadUpdate();
    } catch (e) {
      // error 事件里统一弹窗，这里只防未处理拒绝
    }
  }

  let promptedVersion = null;
  autoUpdater.on("update-available", async (info) => {
    if (promptedVersion === info.version) return; // 周期复查不重复弹窗
    promptedVersion = info.version;
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "发现新版本",
      message: `FSAE悬架 ${info.version} 已发布（当前 ${app.getVersion()}）`,
      detail: "现在下载更新吗？下载在后台进行，进度显示在任务栏和窗口标题；硬点和配置保存在本机，不受更新影响。",
      buttons: ["下载更新", "稍后"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) startDownload();
  });

  autoUpdater.on("download-progress", (p) => {
    const pct = Math.min(100, Math.round(p.percent || 0));
    if (mainWindow) mainWindow.setProgressBar(pct / 100);
    setDownloadTitle(`正在下载更新 ${pct}%`);
  });

  autoUpdater.on("update-downloaded", async (info) => {
    userDownloading = false;
    if (mainWindow) mainWindow.setProgressBar(-1);
    setDownloadTitle(null);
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

  autoUpdater.on("error", async (err) => {
    if (mainWindow) mainWindow.setProgressBar(-1);
    setDownloadTitle(null);
    if (!userDownloading) return; // 启动检查失败（离线/无 Release）：静默
    userDownloading = false;
    const { response } = await dialog.showMessageBox(mainWindow, {
      type: "error",
      title: "更新下载失败",
      message: "新版本没能下载下来",
      detail: `${(err && err.message) || err}\n\n可以重试，或到发布页手动下载 Setup 安装包覆盖安装，硬点和配置不受影响。`,
      buttons: ["重试", "去发布页下载", "取消"],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 0) startDownload();
    else if (response === 1) shell.openExternal(RELEASES_URL);
  });

  scheduleChecks(async () => {
    try {
      await autoUpdater.checkForUpdates();
      return true;
    } catch (e) {
      // 检查失败不弹窗打扰，但留日志并短间隔重试（旧版完全静默且不重试）
      console.warn("update check failed:", (e && e.message) || e);
      return false;
    }
  });
}

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on("second-instance", () => { if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); } });
app.whenReady().then(() => {
  registerAppProtocol();
  createWindow();
  setupAutoUpdate(); // 启动立即检查更新，不人为延迟
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
