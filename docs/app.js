(() => {
  console.log("[app.js] loaded");

  function start() {
    // UMD の存在確認
    if (!window.SpatialId || !window.SpatialId.Space) {
      const m = document.getElementById("msg");
      if (m) m.textContent = "空間IDライブラリが読み込まれていません。index.umd.js のパス/順序を確認してください。";
      return;
    }

    // 要素取得（必須は throw、任意は null）
    function must(id) {
      const el = document.getElementById(id);
      if (!el) throw new Error("Element #" + id + " not found");
      return el;
    }
    function opt(id) {
      return document.getElementById(id);
    }

    // 必須要素
    const formEl = must("calc-form");
    const msgEl = must("msg");

    const zfxyEl = must("zfxy");
    const tilehashEl = must("tilehash");
    const centerEl = must("center");

    const aroundListEl = must("around-list");
    const parentListEl = must("parent-list");
    const childrenListEl = must("children-list");

    const zoomPlusBtn = must("zoom-plus");
    const zoomMinusBtn = must("zoom-minus");
    const clearBtn = must("clear");

    // 任意要素（無くても落ちない）
    const geometryEl = opt("geometry");
    const geomBtn = opt("btn-geometry");
    const geomSampleBtn = opt("btn-geometry-sample");
    const copyMsgEl = opt("copy-msg");

    const Space = window.SpatialId.Space;
    let currentSpace = null;

    function rowForSpace(space) {
      const div = document.createElement("div");
      div.className = "list-item";
      div.innerHTML = `
        <div>
          <strong>${space.zfxyStr.replace(/^\//, "")}</strong>
          <div class="mini">zoom=${space.zoom}, tilehash=${space.id}</div>
        </div>`;
      return div;
    }

    function resetOutput(reason) {
      zfxyEl.textContent = "-";
      tilehashEl.textContent = "-";
      centerEl.textContent = "-";
      aroundListEl.innerHTML = "<div class='mini'>未計算</div>";
      parentListEl.innerHTML = "<div class='mini'>未計算</div>";
      childrenListEl.innerHTML = "<div class='mini'>未計算</div>";
      msgEl.textContent = reason || "";
      if (copyMsgEl) copyMsgEl.textContent = "";
    }

    function renderAll(space) {
      // メイン結果
      zfxyEl.textContent = space.zfxyStr.replace(/^\//, "");
      tilehashEl.textContent = space.id;
      const c = space.center;
      centerEl.textContent = `${c.lng.toFixed(6)}, ${c.lat.toFixed(6)}, ${c.alt}`;

      // 周辺
      try {
        aroundListEl.innerHTML = "";
        const around = space.surroundings();
        if (!around || around.length === 0) {
          aroundListEl.innerHTML = "<div class='mini'>周辺なし</div>";
        } else {
          around.forEach(s => aroundListEl.appendChild(rowForSpace(s)));
        }
      } catch (e) {
        console.error(e);
        aroundListEl.innerHTML = "<div class='mini'>周辺取得エラー</div>";
      }

      // 親
      try {
        parentListEl.innerHTML = "";
        parentListEl.appendChild(rowForSpace(space.parent()));
      } catch (e) {
        console.error(e);
        parentListEl.innerHTML = "<div class='mini'>親なし</div>";
      }

      // 子
      try {
        childrenListEl.innerHTML = "";
        const children = space.children();
        if (!children || children.length === 0) {
          childrenListEl.innerHTML = "<div class='mini'>子なし</div>";
        } else {
          children.forEach(s => childrenListEl.appendChild(rowForSpace(s)));
        }
      } catch (e) {
        console.error(e);
        childrenListEl.innerHTML = "<div class='mini'>子取得エラー</div>";
      }

      msgEl.textContent = "計算が完了しました。";
      if (copyMsgEl) copyMsgEl.textContent = "";
    }

    // 緯度経度フォーム計算
    formEl.addEventListener("submit", (ev) => {
      ev.preventDefault();

      const lat = parseFloat(must("lat").value);
      const lng = parseFloat(must("lng").value);
      const z = parseInt(must("z").value, 10);
      const h = parseFloat(must("h").value);

      if ([lat, lng, z, h].some(v => Number.isNaN(v))) {
        resetOutput("入力値を確認してください（緯度・経度・ズーム・高さ）。");
        return;
      }
      if (z < 0 || z > 30) {
        msgEl.textContent = "ズームレベルは 0〜30 の範囲で入力してください。";
        return;
      }

      try {
        currentSpace = Space.getSpaceByLocation({ lat, lng, alt: h }, z);
        renderAll(currentSpace);
      } catch (e) {
        console.error(e);
        resetOutput("計算中にエラーが発生しました。入力値とズームを確認してください。");
      }
    });

    // Geometry（GeoJSON）から計算
    function spaceFromGeometryText(text) {
      let geom;
      try {
        geom = JSON.parse(text);
      } catch {
        throw new Error("GeoJSON の解析に失敗しました。");
      }

      // Feature なら geometry を抜く
      if (geom && geom.type === "Feature" && geom.geometry) geom = geom.geometry;

      let lng, lat;

      if (!geom || typeof geom.type !== "string") {
        throw new Error("GeoJSON Geometry / Feature を入力してください。");
      }

      if (geom.type === "Point") {
        [lng, lat] = geom.coordinates;
      } else if (geom.type === "Polygon") {
        // ざっくり中心（外周リングの平均）。厳密重心ではないがGUI用途として十分
        const ring = geom.coordinates?.[0];
        if (!Array.isArray(ring) || ring.length < 3) throw new Error("Polygon の coordinates が不正です。");
        let sx = 0, sy = 0, n = 0;
        ring.forEach(p => { sx += p[0]; sy += p[1]; n++; });
        lng = sx / n; lat = sy / n;
      } else if (geom.type === "LineString") {
        const p0 = geom.coordinates?.[0];
        if (!Array.isArray(p0)) throw new Error("LineString の coordinates が不正です。");
        [lng, lat] = p0;
      } else {
        throw new Error("現在は Point / Polygon / LineString のみ対応しています。");
      }

      if ([lng, lat].some(v => typeof v !== "number" || Number.isNaN(v))) {
        throw new Error("座標が不正です（[lng, lat] の数値を確認してください）。");
      }

      return { lng, lat };
    }

    if (geomBtn && geometryEl) {
      geomBtn.addEventListener("click", () => {
        const text = geometryEl.value.trim();
        if (!text) {
          msgEl.textContent = "Geometry（GeoJSON）を入力してください。";
          return;
        }

        let lng, lat;
        try {
          ({ lng, lat } = spaceFromGeometryText(text));
        } catch (e) {
          msgEl.textContent = e.message || "Geometry の処理に失敗しました。";
          return;
        }

        must("lat").value = String(lat);
        must("lng").value = String(lng);

        const z = parseInt(must("z").value, 10);
        const h = parseFloat(must("h").value);

        try {
          currentSpace = Space.getSpaceByLocation({ lat, lng, alt: h }, z);
          renderAll(currentSpace);
          msgEl.textContent = "Geometry から緯度経度へ反映して計算しました。";
        } catch (e) {
          console.error(e);
          resetOutput("Geometry からの計算でエラーが発生しました。");
        }
      });
    }

    if (geomSampleBtn && geometryEl) {
      geomSampleBtn.addEventListener("click", () => {
        geometryEl.value = `{
  "type": "Point",
  "coordinates": [139.767125, 35.681236]
}`;
        msgEl.textContent = "サンプルを挿入しました。";
      });
    }

    // tilehash クリックでコピー
    tilehashEl.classList.add("clickable");
    tilehashEl.addEventListener("click", async () => {
      const text = tilehashEl.textContent.trim();
      if (!text || text === "-") return;

      try {
        await navigator.clipboard.writeText(text);
        if (copyMsgEl) copyMsgEl.textContent = "コピーしました";
      } catch (e) {
        // クリップボードAPIが不可の場合のフォールバック
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        if (copyMsgEl) copyMsgEl.textContent = "コピーしました";
      }
    });

    // ズーム操作
    zoomPlusBtn.addEventListener("click", () => {
      if (!currentSpace) { msgEl.textContent = "まず計算してください。"; return; }
      const nextZoom = currentSpace.zoom + 1;
      if (nextZoom > 30) { msgEl.textContent = "最大 30 です。"; return; }
      const c = currentSpace.center;
      currentSpace = Space.getSpaceByLocation({ lat: c.lat, lng: c.lng, alt: c.alt }, nextZoom);
      must("z").value = String(currentSpace.zoom);
      renderAll(currentSpace);
      msgEl.textContent = `ズームを ${nextZoom} に変更しました。`;
    });

    zoomMinusBtn.addEventListener("click", () => {
      if (!currentSpace) { msgEl.textContent = "まず計算してください。"; return; }
      const nextZoom = currentSpace.zoom - 1;
      if (nextZoom < 0) { msgEl.textContent = "最小 0 です。"; return; }
      const c = currentSpace.center;
      currentSpace = Space.getSpaceByLocation({ lat: c.lat, lng: c.lng, alt: c.alt }, nextZoom);
      must("z").value = String(currentSpace.zoom);
      renderAll(currentSpace);
      msgEl.textContent = `ズームを ${nextZoom} に変更しました。`;
    });

    // クリア
    clearBtn.addEventListener("click", () => {
      must("lat").value = "";
      must("lng").value = "";
      must("z").value = "25";
      must("h").value = "0";
      if (geometryEl) geometryEl.value = "";
      resetOutput("入力をクリアしました。");
    });

    msgEl.textContent = "準備完了。";
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
