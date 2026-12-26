// STP/STEP -> 三角网格（occt-import-js WASM，本地转换，不联网）
// 输出口径：verts [[x,y,z]...] mm，tris [[i,j,k]...]
// 优先在 Worker 里三角化（大车架要几十秒，主线程跑会冻死界面像没反应），
// 主线程报已用时间；Worker 起不来时回退主线程。偏差 0.2mm，面数超限自动放粗。
(function () {
  function wasmBase() {
    // Electron 打包版页面是 file://，wasm 经主进程 app:// 协议 fetch 最稳；
    // 安卓/网页版同源相对路径即可。
    return location.protocol === "file:" ? "app://bundle/vendor/" : "vendor/";
  }
  function unpack(vertsF, trisU) {
    const verts = new Array(vertsF.length / 3), tris = new Array(trisU.length / 3);
    for (let i = 0; i < verts.length; i++)
      verts[i] = [vertsF[i * 3], vertsF[i * 3 + 1], vertsF[i * 3 + 2]];
    for (let i = 0; i < tris.length; i++)
      tris[i] = [trisU[i * 3], trisU[i * 3 + 1], trisU[i * 3 + 2]];
    return { verts, tris };
  }
  function convertInWorker(arrayBuffer, onStatus) {
    return new Promise((resolve, reject) => {
      let worker;
      try { worker = new Worker("stp-worker.js"); }
      catch (e) { reject(Object.assign(new Error("Worker 不可用"), { workerUnavailable: true })); return; }
      const t0 = Date.now();
      let lastMsg = "正在加载 STEP 转换引擎（WASM）…";
      const tick = () => { if (onStatus)
        onStatus(lastMsg + "（已用 " + Math.round((Date.now() - t0) / 1000) + " s）"); };
      tick();
      const timer = setInterval(tick, 1000);
      const timeout = setTimeout(() => finish(reject,
        new Error("STEP 转换超时（>10 分钟），文件可能过大或实体异常")), 600000);
      let settled = false;
      function finish(fn, v) {
        if (settled) return; settled = true;
        clearInterval(timer); clearTimeout(timeout);
        try { worker.terminate(); } catch (e) {}
        fn(v);
      }
      worker.onmessage = (ev) => {
        const d = ev.data || {};
        if (d.type === "status") { lastMsg = d.msg; tick(); }
        else if (d.type === "done") finish(resolve, unpack(d.verts, d.tris));
        else if (d.type === "error") finish(reject, new Error(d.msg));
      };
      worker.onerror = (e) => finish(reject, Object.assign(
        new Error("STEP 转换 Worker 出错：" + (e.message || "未知错误")),
        { workerUnavailable: true }));
      // 复制一份再 transfer，原始 buffer 留给失败回退
      const copy = arrayBuffer.slice(0);
      worker.postMessage({ buffer: copy, wasmBase: wasmBase() }, [copy]);
    });
  }
  let occtPromise = null;
  function convertMainThread(arrayBuffer, onStatus) {
    if (typeof occtimportjs !== "function")
      return Promise.reject(new Error("occt-import-js 未加载（vendor/occt-import-js.js 缺失或被拦截）"));
    if (!occtPromise) {
      if (onStatus) onStatus("正在加载 STEP 转换引擎（WASM）…");
      occtPromise = new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
          if (!settled) { settled = true; occtPromise = null;
            reject(new Error("STEP 转换引擎加载超时（WASM 未能加载，请重启 App 后重试）")); }
        }, 60000);
        const done = (fn, v) => { if (!settled) { settled = true; clearTimeout(timer); fn(v); } };
        try {
          occtimportjs({
            locateFile: (f) => wasmBase() + f,
            // Emscripten 加载失败默认 abort 且不 reject，不接 onAbort 就会静默挂死
            onAbort: (what) => { occtPromise = null;
              done(reject, new Error("STEP 转换引擎加载失败：" + what)); },
          }).then((m) => done(resolve, m), (e) => { occtPromise = null; done(reject, e); });
        } catch (e) { occtPromise = null; done(reject, e); }
      });
    }
    return occtPromise.then(async (occt) => {
      if (onStatus) onStatus("正在三角化 STEP（大文件可能需要几十秒，界面会短暂无响应）…");
      await new Promise((r) => setTimeout(r, 30));
      const result = occt.ReadStepFile(new Uint8Array(arrayBuffer), {
        linearUnit: "millimeter",
        linearDeflectionType: "absolute_value",
        linearDeflection: 0.2,
        angularDeflection: 0.2,
      });
      if (!result || !result.success || !result.meshes || !result.meshes.length)
        throw new Error("STEP 读取/三角化失败（文件损坏、不是 AP203/AP214，或无实体面）");
      const verts = [], tris = [];
      for (const mesh of result.meshes) {
        const pos = mesh.attributes.position.array, idx = mesh.index.array, base = verts.length;
        for (let i = 0; i < pos.length; i += 3)
          verts.push([Math.round(pos[i] * 1000) / 1000, Math.round(pos[i + 1] * 1000) / 1000, Math.round(pos[i + 2] * 1000) / 1000]);
        for (let i = 0; i < idx.length; i += 3)
          tris.push([base + idx[i], base + idx[i + 1], base + idx[i + 2]]);
      }
      if (!verts.length || !tris.length) throw new Error("STEP 无三角面");
      if (verts.length > 500000 || tris.length > 1000000)
        throw new Error("网格过大（>50万点/100万面），请先简化");
      return { verts, tris };
    });
  }
  window.convertStepToMesh = async function (arrayBuffer, onStatus) {
    try {
      return await convertInWorker(arrayBuffer, onStatus);
    } catch (e) {
      if (!e.workerUnavailable) throw e;
      if (onStatus) onStatus("Worker 不可用，改在主线程转换…");
      return convertMainThread(arrayBuffer, onStatus);
    }
  };
})();
