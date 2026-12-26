// STEP 三角化 Worker：大车架 STP 同步三角化要几十秒，放主线程会把界面冻死、
// 看起来像没反应。Worker 里跑，主线程用计时器报已用时间。
importScripts("vendor/occt-import-js.js");
let occtPromise = null;
function loadOcct(wasmBase) {
  if (!occtPromise) {
    occtPromise = new Promise((resolve, reject) => {
      try {
        occtimportjs({
          locateFile: (f) => wasmBase + f,
          onAbort: (what) => { occtPromise = null;
            reject(new Error("STEP 转换引擎加载失败：" + what)); },
        }).then(resolve, (e) => { occtPromise = null; reject(e); });
      } catch (e) { occtPromise = null; reject(e); }
    });
  }
  return occtPromise;
}
onmessage = async function (ev) {
  const { buffer, wasmBase } = ev.data;
  try {
    const occt = await loadOcct(wasmBase);
    postMessage({ type: "status", msg: "正在三角化 STEP（大文件可能需要几十秒）…" });
    // 先细后粗：0.2mm 偏差；面数超限自动放粗重试，避免大车架直接失败
    let result = null, usedDeflection = null;
    for (const defl of [0.2, 0.5, 0.8]) {
      result = occt.ReadStepFile(new Uint8Array(buffer), {
        linearUnit: "millimeter",
        linearDeflectionType: "absolute_value",
        linearDeflection: defl,
        angularDeflection: defl === 0.2 ? 0.2 : 0.5,
      });
      usedDeflection = defl;
      if (!result || !result.success || !result.meshes || !result.meshes.length) break;
      let nTri = 0;
      for (const m of result.meshes) nTri += m.index.array.length / 3;
      if (nTri <= 900000) break;
      postMessage({ type: "status", msg: "网格过密（" + nTri + " 面），放粗偏差重试…" });
    }
    if (!result || !result.success || !result.meshes || !result.meshes.length)
      throw new Error("STEP 读取/三角化失败（文件损坏、不是 AP203/AP214，或无实体面）");
    let nV = 0, nT = 0;
    for (const m of result.meshes) { nV += m.attributes.position.array.length / 3; nT += m.index.array.length / 3; }
    if (!nV || !nT) throw new Error("STEP 无三角面");
    if (nV > 500000 || nT > 1000000) throw new Error("网格过大（>50万点/100万面），请先简化");
    const verts = new Float64Array(nV * 3), tris = new Uint32Array(nT * 3);
    let vo = 0, to = 0;
    for (const m of result.meshes) {
      const pos = m.attributes.position.array, idx = m.index.array, base = vo / 3;
      for (let i = 0; i < pos.length; i++) verts[vo++] = Math.round(pos[i] * 1000) / 1000;
      for (let i = 0; i < idx.length; i++) tris[to++] = base + idx[i];
    }
    postMessage({ type: "done", verts, tris, deflection: usedDeflection },
      [verts.buffer, tris.buffer]);
  } catch (e) {
    postMessage({ type: "error", msg: (e && e.message) || String(e) });
  }
};
