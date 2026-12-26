/* 启动更新检查（安卓 / 网页版）。
   桌面版由 electron/main.js 的 electron-updater 处理，这里跳过。
   发新版时同步改 package.json 的 version 和下面的 APP_VERSION，
   并打同名标签（如 v1.1.0）发布 Release。 */
(function () {
  "use strict";
  var APP_VERSION = "1.1.2";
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

  function showPrompt(rel) {
    var dismissed = null;
    try { dismissed = localStorage.getItem("fsae-update-dismissed"); } catch (e) {}
    if (dismissed === rel.tag_name) return;

    var isAndroid = /Android/i.test(navigator.userAgent);
    var url = rel.html_url;
    var assets = rel.assets || [];
    for (var i = 0; i < assets.length; i++) {
      if (isAndroid && /\.apk$/i.test(assets[i].name)) { url = assets[i].browser_download_url; break; }
    }

    var bar = document.createElement("div");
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

  function check() {
    if (!window.fetch) return;
    fetch("https://api.github.com/repos/" + REPO + "/releases/latest", {
      headers: { Accept: "application/vnd.github+json" },
    })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (rel) {
        if (rel && rel.tag_name && cmpVer(rel.tag_name, APP_VERSION) > 0) showPrompt(rel);
      })
      .catch(function () { /* 离线或还没有 Release：静默 */ });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { setTimeout(check, 1500); });
  } else {
    setTimeout(check, 1500);
  }
})();
