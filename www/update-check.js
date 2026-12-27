/* 启动更新检查（安卓 / 网页版）。
   桌面版由 electron/main.js 的 electron-updater 处理，这里跳过。
   发新版时同步改 package.json 的 version 和下面的 APP_VERSION，
   并打同名标签（如 v1.1.0）发布 Release。 */
(function () {
  "use strict";
  var APP_VERSION = "1.3.3";
  var REPO = "boboji995/fsae-suspension-app";
  if (/[?&]platform=electron\b/.test(location.search)) return;

  function cmpVer(a, b) {
    var pa = String(a).replace(/^v/, "").split(".").map(function (n) { return parseInt(n, 10) || 0; });
    var pb = String(b).replace(/^v/, "").split(".").map(function (n) { return parseInt(n, 10) || 0; });
    for (var i = 0; i < 3; i++) {
      if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
    }
    return 0;
  }

  var promptedTag = null;
  function showPrompt(rel) {
    if (promptedTag === rel.tag_name) return; // 周期复查不重复弹窗
    var dismissed = null;
    try { dismissed = localStorage.getItem("fsae-update-dismissed"); } catch (e) {}
    if (dismissed === rel.tag_name) return;
    promptedTag = rel.tag_name;

    var isAndroid = /Android/i.test(navigator.userAgent);
    var url = rel.html_url;
    var assets = rel.assets || [];
    for (var i = 0; i < assets.length; i++) {
      if (isAndroid && /\.apk$/i.test(assets[i].name)) { url = assets[i].browser_download_url; break; }
    }

    var old = document.getElementById("fsae-update-bar");
    if (old) old.remove(); // 复查发现更新的版本时替换旧提示，不叠加
    var bar = document.createElement("div");
    bar.id = "fsae-update-bar";
    bar.setAttribute("role", "alert");
    bar.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:99999;max-width:320px;" +
      "background:#0f172a;color:#e2e8f0;border:1px solid #22d3ee;border-radius:12px;" +
      "padding:14px 16px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.45)";
    bar.innerHTML =
      "<div style='font-weight:700;margin-bottom:4px'>发现新版本 " + rel.tag_name + "</div>" +
      "<div style='opacity:.85;margin-bottom:10px'>当前 " + APP_VERSION +
      "，更新后硬点和配置不受影响。</div>";

    var dl = document.createElement("button");
    dl.textContent = isAndroid ? "下载新版 APK" : "去下载新版";
    dl.style.cssText =
      "background:#0891b2;color:#fff;border:0;border-radius:8px;padding:7px 14px;cursor:pointer;font:inherit";
    dl.onclick = function () { window.open(url, "_blank"); };

    var later = document.createElement("button");
    later.textContent = "稍后";
    later.style.cssText =
      "background:transparent;color:#94a3b8;border:0;padding:7px 10px;cursor:pointer;font:inherit";
    later.onclick = function () {
      try { localStorage.setItem("fsae-update-dismissed", rel.tag_name); } catch (e) {}
      bar.remove();
    };

    bar.appendChild(dl);
    bar.appendChild(later);
    document.body.appendChild(bar);
  }

  // 返回 Promise<boolean>：true=检查成功，false=失败（离线/HTTP 错误/超时），供调度重试。
  function check() {
    if (!window.fetch) return Promise.resolve(false);
    var opts = {
      headers: { Accept: "application/vnd.github+json" },
      cache: "no-store", // 不吃浏览器缓存，避免新 Release 被旧响应挡住
    };
    var timer = null;
    if (window.AbortController) {
      var ctrl = new AbortController();
      opts.signal = ctrl.signal;
      timer = setTimeout(function () { ctrl.abort(); }, 10000);
    }
    return fetch("https://api.github.com/repos/" + REPO + "/releases/latest", opts)
      .then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        return r.json();
      })
      .then(function (rel) {
        if (timer) clearTimeout(timer);
        if (rel && rel.tag_name && cmpVer(rel.tag_name, APP_VERSION) > 0) showPrompt(rel);
        return true;
      })
      .catch(function () { /* 离线或还没有 Release：静默，调度层负责重试 */
        if (timer) clearTimeout(timer);
        return false;
      });
  }

  // 检查调度（与 electron/main.js 一致）：启动立即查，不人为延迟；
  // 失败短间隔重试（15s→30s→60s→120s 封顶），成功后每 10 分钟复查。
  var failStreak = 0;
  var lastCheckAt = 0;
  var timer = null;
  var inFlight = false;
  function run() {
    if (inFlight) return;
    inFlight = true;
    lastCheckAt = Date.now();
    check().then(function (ok) {
      inFlight = false;
      failStreak = ok ? 0 : failStreak + 1;
      var delay = ok ? 10 * 60 * 1000
                     : Math.min(15 * Math.pow(2, failStreak - 1), 120) * 1000;
      clearTimeout(timer);
      timer = setTimeout(run, delay);
    });
  }
  run(); // 脚本在 </body> 前，document.body 已存在，立即检查不等 DOMContentLoaded
  // 切回前台且距上次检查超 60s 时补查一次（安卓从后台恢复、网页切回标签页）
  function recheckIfStale() {
    if (Date.now() - lastCheckAt > 60 * 1000) { clearTimeout(timer); run(); }
  }
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) recheckIfStale();
  });
  window.addEventListener("focus", recheckIfStale);
})();
