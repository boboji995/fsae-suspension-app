// 把 occt-import-js 的 js/wasm 复制进 www/vendor（打包时随 App 一起分发）
const fs = require("fs");
const path = require("path");
const src = path.join(__dirname, "..", "node_modules", "occt-import-js", "dist");
const dst = path.join(__dirname, "..", "www", "vendor");
fs.mkdirSync(dst, { recursive: true });
for (const f of ["occt-import-js.js", "occt-import-js.wasm", "license.occt-import-js.txt", "license.occt.txt"]) {
  fs.copyFileSync(path.join(src, f), path.join(dst, f));
  console.log("copied", f);
}
