# FSAE 悬架 App

FSAE 赛车悬架设计工具：前悬双叉臂直推、后悬解耦摇臂（横置/斜置弹簧）、后悬直推三种模式。运动学参数与 Adams 对标（camber/toe/MR/RC），支持反向优化、车架距离校核、Adams 硬点 .cmd 与 CATIA 点导出。

## 下载安装

到本仓库 **Releases** 页下载最新版：

- Windows：`FSAE悬架App Setup x.x.x.exe`（安装版）或 portable 免安装版，双击运行。首次运行 Windows 可能提示未知发布者，点「更多信息 → 仍要运行」。
- 安卓：`app-debug.apk`，手机上允许「安装未知应用」后安装。

没有 Release 时，可在 **Actions** 页打开最近一次成功的 Build App 运行，在 Artifacts 里下载 `windows-exe` / `android-apk`。

## 使用

- 打开后选前悬/后悬模式，① 页改硬点和整车参数，所有参数实时重算。
- MR = 轮跳 ÷ 减震器行程；后悬解耦 MR 分横置（heave）与斜置（roll）。
- 车架导入在前悬 ⑨ 页，全局共享、自动保存：可直接导入 CATIA 导出的 `.stp` 车架文件，App 内自动转三角网格（本地转换，不联网）；也可导入网格 JSON。
- 导出 Adams 硬点时按弹窗填两段式子系统前缀 `.装配.子系统`，名称与 Adams 模板一致。

## 更新

App 会自动提示更新，不用盯着仓库：

- Windows 安装版：启动时自动检查新版，弹窗确认后后台下载，下载完提示重启安装。
- Windows 免安装版 / 安卓 / 网页版：启动时检查新版，有新版弹窗提示，点按钮跳到下载页（安卓直接下新版 APK），覆盖安装即可。
- 硬点和配置保存在本机，不受更新影响；离线或没有新版时不会打扰。

给别人下载：把本仓库 **Releases** 页链接发过去，下载最新版 .exe / .apk 即可，公开仓库不用登录。

发新版流程（维护者）：改 `package.json` 的 `version` 和 `www/update-check.js` 的 `APP_VERSION`（两处一致），推送后打同名标签（如 `v1.1.0`），GitHub Actions 自动打包并发布到 Releases（含桌面自动更新需要的 `latest.yml`）。只推 `main` 不打标签时，安装包在 Actions 的 Artifacts 里，不会触发用户更新提示。

## 本地开发

```bash
npm install
npm start          # Electron 桌面版调试
npm run dist:win   # 打包 Windows .exe（需 Windows）
npx cap add android && npm run cap:sync   # 安卓工程
```

App 主体是 `www/index.html`（单文件）；STP 转换用 occt-import-js（OpenCASCADE WASM），构建时由 `scripts/prepare-www.js` 复制到 `www/vendor/`。
