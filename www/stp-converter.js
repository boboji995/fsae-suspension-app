// STP/STEP -> 三角网格（occt-import-js WASM，本地转换，不联网）
// 输出与 STP转JSON.pyw 相同口径：verts [[x,y,z]...] mm，tris [[i,j,k]...]
(function () {
  let occtPromise = null;
  function loadOcct() {
    if (!occtPromise) {
      if (typeof occtimportjs !== "function") return Promise.reject(new Error("occt-import-js 未加载"));
      occtPromise = occtimportjs({ locateFile: (f) => "vendor/" + f });
    }
    return occtPromise;
  }
  window.convertStepToMesh = async function (arrayBuffer) {
    const occt = await loadOcct();
    const result = occt.ReadStepFile(new Uint8Array(arrayBuffer), {
      linearUnit: "millimeter",
      linearDeflectionType: "absolute_value",
      linearDeflection: 0.8,
      angularDeflection: 0.5,
    });
    if (!result || !result.success || !result.meshes || !result.meshes.length)
      throw new Error("STEP 读取/三角化失败");
    const verts = [], tris = [];
    for (const mesh of result.meshes) {
      const pos = mesh.attributes.position.array;
      const idx = mesh.index.array;
      const base = verts.length;
      for (let i = 0; i < pos.length; i += 3)
        verts.push([Math.round(pos[i] * 1000) / 1000, Math.round(pos[i + 1] * 1000) / 1000, Math.round(pos[i + 2] * 1000) / 1000]);
      for (let i = 0; i < idx.length; i += 3)
        tris.push([base + idx[i], base + idx[i + 1], base + idx[i + 2]]);
    }
    if (!verts.length || !tris.length) throw new Error("STEP 无三角面");
    if (verts.length > 500000 || tris.length > 1000000) throw new Error("网格过大（>50万点/100万面），请先简化");
    return { verts, tris };
  };
})();
