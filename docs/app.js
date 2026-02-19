(() => {
  console.log("[app.js] loaded");

  function start() {
    const msgEl = document.getElementById("msg");
    const warnEl = document.getElementById("geom-warn");

    function setMsg(text) {
      if (msgEl) msgEl.textContent = text || "";
    }
    function setWarn(text) {
      if (warnEl) warnEl.textContent = text || "";
    }

    // UMD の存在確認
    if (!window.SpatialId || !window.SpatialId.Space) {
      setMsg("空間IDライブラリが読み込まれていません。index.html の <script src> のパス/順序を確認してください。");
      return;
    }

    // 要素取得
    function $(id) {
      const el = document.getElementById(id);
      if (!el) throw new Error("Element #" + id + " not found");
      return el;
    }

    // 主要要素
    const Space = window.SpatialId.Space;
    let currentSpace = null;
    let lastGeojsonForDownload = null;

    // ① 緯度経度フォーム
    const formEl = $("calc-form");

    // ② ID入力
    const idInputEl = $("id-input");
    const idBtnEl = $("btn-id");

    // ③ GeoJSON入力
    const geometryEl = $("geometry");
    const geomBtnEl = $("btn-geometry");
    const geomSampleBtnEl = $("btn-geometry-sample");
    const geomBoundingBtnEl = $("btn-geometry-bounding");
    const geomSpacesBtnEl = $("btn-geometry-spaces");
    const geomZoomEl = $("geom-zoom");
    const geomMinZoomEl = $("geom-min-zoom");

    // 結果
    const zfxyEl = $("zfxy");
    const tilehashEl = $("tilehash");
    const centerEl = $("center");
    const geojsonOutEl = $("geojson-out");
    const v3dTableEl = $("v3d-table");
    const v3dTbody = v3dTableEl.querySelector("tbody");

    // 階層
    const aroundListEl = $("around-list");
    const parentListEl = $("parent-list");
    const childrenListEl = $("children-list");
    const parentAtZoomEl = $("parent-atzoom");
    const parentBtnEl = $("btn-parent");

    // Geometry結果
    const boundingListEl = $("bounding-list");
    const spacesListEl = $("spaces-list");
    const spacesCountEl = $("spaces-count");

    // 操作
    const clearBtn = $("clear");
    const sampleLocBtn = $("btn-sample-loc");
    const sampleIdBtn = $("btn-sample-id");
    const downloadGeojsonBtn = $("btn-download-geojson");

    // move
    const moveStepEl = $("move-step");
    const btnNorth = $("btn-north");
    const btnSouth = $("btn-south");
    const btnEast = $("btn-east");
    const btnWest = $("btn-west");
    const btnUp = $("btn-up");
    const btnDown = $("btn-down");
    const moveXEl = $("move-x");
    const moveYEl = $("move-y");
    const moveFEl = $("move-f");
    const moveBtnEl = $("btn-move");

    // contains
    const containsLngLatEl = $("contains-lnglat");
    const containsAltEl = $("contains-alt");
    const containsBtnEl = $("btn-contains");
    const containsResultEl = $("contains-result");

    // helper: 行生成
    function rowForSpace(space) {
      const div = document.createElement("div");
      div.className = "list-item";

      const left = document.createElement("div");
      left.innerHTML =
        `<div><strong class="clickable" data-copy="${escapeHtml(space.zfxyStr.replace(/^\//, ""))}">${escapeHtml(space.zfxyStr.replace(/^\//, ""))}</strong></div>` +
        `<div class="mini">zoom=${space.zoom}, tilehash=<span class="clickable" data-copy="${escapeHtml(space.id)}">${escapeHtml(space.id)}</span></div>`;

      div.appendChild(left);
      return div;
    }

    // helper: HTMLエスケープ
    function escapeHtml(s) {
      return String(s)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
    }

    // helper: コピー
    async function copyText(text) {
      try {
        await navigator.clipboard.writeText(String(text));
        setMsg("コピーしました: " + String(text).slice(0, 80));
      } catch (e) {
        console.warn("clipboard failed", e);
        setMsg("コピーに失敗しました（ブラウザ権限をご確認ください）");
      }
    }

    // helper: クリックでコピー（data-copy）
    document.addEventListener("click", (ev) => {
      const t = ev.target;
      if (t && t.dataset && typeof t.dataset.copy !== "undefined") {
        copyText(t.dataset.copy);
      }
    });

    // クリックコピー（主要結果）
    zfxyEl.addEventListener("click", () => {
      if (zfxyEl.textContent && zfxyEl.textContent !== "-") copyText(zfxyEl.textContent);
    });
    tilehashEl.addEventListener("click", () => {
      if (tilehashEl.textContent && tilehashEl.textContent !== "-") copyText(tilehashEl.textContent);
    });
    centerEl.addEventListener("click", () => {
      if (centerEl.textContent && centerEl.textContent !== "-") copyText(centerEl.textContent);
    });
    geojsonOutEl.addEventListener("click", () => {
      if (geojsonOutEl.textContent && geojsonOutEl.textContent !== "-") copyText(geojsonOutEl.textContent);
    });

    // helper: 入力値取得
    function getLocInputs() {
      const lat = parseFloat(($("lat").value || "").trim());
      const lng = parseFloat(($("lng").value || "").trim());
      const z = parseInt(($("z").value || "25").trim(), 10);
      const h = parseFloat(($("h").value || "0").trim());
      return { lat, lng, z, h };
    }

    // helper: 安全なJSON parse
    function safeJsonParse(text) {
      try {
        return { ok: true, value: JSON.parse(text) };
      } catch (e) {
        return { ok: false, error: e };
      }
    }

    // helper: GeoJSONからBBox（[minLng,minLat,maxLng,maxLat]）
    function bboxFromGeoJson(anyGeoJson) {
      // Geometry/Feature/FeatureCollection を受ける
      function eachCoord(g, fn) {
        if (!g) return;

        if (g.type === "Feature") return eachCoord(g.geometry, fn);
        if (g.type === "FeatureCollection") {
          (g.features || []).forEach((f) => eachCoord(f, fn));
          return;
        }

        const type = g.type;
        const c = g.coordinates;

        if (type === "Point") {
          fn(c);
          return;
        }
        if (type === "MultiPoint" || type === "LineString") {
          c.forEach(fn);
          return;
        }
        if (type === "MultiLineString" || type === "Polygon") {
          c.forEach((ring) => ring.forEach(fn));
          return;
        }
        if (type === "MultiPolygon") {
          c.forEach((poly) => poly.forEach((ring) => ring.forEach(fn)));
          return;
        }
        if (type === "GeometryCollection") {
          (g.geometries || []).forEach((gg) => eachCoord(gg, fn));
          return;
        }
      }

      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      let count = 0;

      eachCoord(anyGeoJson, (pt) => {
        if (!pt || pt.length < 2) return;
        const x = Number(pt[0]);
        const y = Number(pt[1]);
        if (!Number.isFinite(x) || !Number.isFinite(y)) return;
        count++;
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      });

      if (count === 0) throw new Error("GeoJSONから座標が取得できませんでした。");
      return [minX, minY, maxX, maxY];
    }

    // helper: bbox中心
    function centerFromBbox(b) {
      return { lng: (b[0] + b[2]) / 2, lat: (b[1] + b[3]) / 2 };
    }

    // helper: Feature/FeatureCollection対応で Geometry を取り出す（基本はそのまま）
    function extractGeometry(anyGeoJson) {
      if (!anyGeoJson) return null;
      if (anyGeoJson.type === "Feature") return anyGeoJson.geometry;
      if (anyGeoJson.type === "FeatureCollection") {
        // FeatureCollectionはライブラリ関数が想定していないことがあるので、
        // bboxからPolygonを作って代替入力にする（安全側）
        const b = bboxFromGeoJson(anyGeoJson);
        return {
          type: "Polygon",
          coordinates: [[
            [b[0], b[1]],
            [b[0], b[3]],
            [b[2], b[3]],
            [b[2], b[1]],
            [b[0], b[1]],
          ]],
        };
      }
      return anyGeoJson; // Geometry
    }

    // 表示更新（共通）
    function renderAll(space) {
      currentSpace = space;

      // メイン
      zfxyEl.textContent = space.zfxyStr.replace(/^\//, "");
      tilehashEl.textContent = space.id;

      const c = space.center;
      centerEl.textContent = `${c.lng.toFixed(6)}, ${c.lat.toFixed(6)}, ${c.alt}`;

      // toGeoJSON
      try {
        const gj = space.toGeoJSON();
        lastGeojsonForDownload = gj;
        geojsonOutEl.textContent = JSON.stringify(gj, null, 2);
        geojsonOutEl.dataset.copy = geojsonOutEl.textContent;
      } catch (e) {
        console.error(e);
        geojsonOutEl.textContent = "-";
        lastGeojsonForDownload = null;
      }

      // vertices3d
      try {
        const verts = space.vertices3d();
        v3dTbody.innerHTML = "";
        verts.forEach((v, idx) => {
          const tr = document.createElement("tr");
          tr.innerHTML = `<td>${idx}</td><td>${Number(v[0]).toFixed(6)}</td><td>${Number(v[1]).toFixed(6)}</td><td>${v[2]}</td>`;
          v3dTbody.appendChild(tr);
        });
      } catch (e) {
        console.error(e);
        v3dTbody.innerHTML = `<tr><td colspan="4" class="mini">エラー</td></tr>`;
      }

      // 周辺
      try {
        const around = space.surroundings();
        aroundListEl.innerHTML = "";
        if (!around || around.length === 0) {
          aroundListEl.innerHTML = '<div class="mini">周辺がありません</div>';
        } else {
          around.forEach((s) => aroundListEl.appendChild(rowForSpace(s)));
        }
      } catch (e) {
        console.error(e);
        aroundListEl.innerHTML = '<div class="mini">周辺の表示でエラーが発生しました</div>';
      }

      // 親
      try {
        const parent = space.parent();
        parentListEl.innerHTML = "";
        parentListEl.appendChild(rowForSpace(parent));
      } catch (e) {
        console.error(e);
        parentListEl.innerHTML = '<div class="mini">親の表示でエラーが発生しました</div>';
      }

      // 子
      try {
        const children = space.children();
        childrenListEl.innerHTML = "";
        if (!children || children.length === 0) {
          childrenListEl.innerHTML = '<div class="mini">子がありません</div>';
        } else {
          children.forEach((s) => childrenListEl.appendChild(rowForSpace(s)));
        }
      } catch (e) {
        console.error(e);
        childrenListEl.innerHTML = '<div class="mini">子の表示でエラーが発生しました</div>';
      }

      // contains結果はリセット
      containsResultEl.textContent = "-";

      setMsg("レンダリング完了: " + space.zfxyStr);
    }

    // ==========
    // ① 緯度経度 → Space
    // ==========
    formEl.addEventListener("submit", (ev) => {
      ev.preventDefault();
      setWarn("");

      const { lat, lng, z, h } = getLocInputs();

      if ([lat, lng, z, h].some((v) => Number.isNaN(v))) {
        setMsg("入力値を確認してください（緯度・経度・ズーム・高さ）。");
        return;
      }
      if (z < 0 || z > 30) {
        setMsg("ズームレベルは 0〜30 の範囲で入力してください。");
        return;
      }

      try {
        const space = Space.getSpaceByLocation({ lat, lng, alt: h }, z);
        renderAll(space);
      } catch (e) {
        console.error(e);
        setMsg("計算中にエラーが発生しました。入力値とズームを確認してください。");
      }
    });

    // サンプル（location）
    sampleLocBtn.addEventListener("click", () => {
      $("lat").value = "35.681236";
      $("lng").value = "139.767125";
      $("z").value = "25";
      $("h").value = "0";
      setMsg("サンプルを挿入しました。計算を押してください。");
    });

    // ==========
    // ② ID → Space
    // ==========
    idBtnEl.addEventListener("click", () => {
      setWarn("");
      const s = (idInputEl.value || "").trim();
      if (!s) {
        setMsg("ID（tilehash または z/f/x/y）を入力してください。");
        return;
      }

      try {
        // z/f/x/y っぽい場合（/区切り）
        const looksZfxy = s.includes("/") && /\/?\d+\/-?\d+\/\d+\/\d+/.test(s);
        const space = looksZfxy ? Space.getSpaceByZFXY(s) : Space.getSpaceById(s);
        renderAll(space);

        // UI入力も更新（代表点として center を反映）
        const c = space.center;
        $("lat").value = String(c.lat);
        $("lng").value = String(c.lng);
        $("z").value = String(space.zoom);
        $("h").value = String(c.alt);

      } catch (e) {
        console.error(e);
        setMsg("IDの解析に失敗しました。tilehash または z/f/x/y を確認してください。");
      }
    });

    // サンプル（ID）
    sampleIdBtn.addEventListener("click", () => {
      idInputEl.value = "25/0/29085312/12924340";
      setMsg("サンプルを挿入しました。IDから計算を押してください。");
    });

    // ==========
    // ③ GeoJSON → 代表点からSpace
    // ==========
    geomBtnEl.addEventListener("click", () => {
      setWarn("");

      const text = (geometryEl.value || "").trim();
      if (!text) {
        setMsg("Geometry（GeoJSON）を入力してください。");
        return;
      }

      const parsed = safeJsonParse(text);
      if (!parsed.ok) {
        setMsg("GeoJSON の解析に失敗しました。JSON形式を確認してください。");
        return;
      }

      try {
        const bbox = bboxFromGeoJson(parsed.value);
        const ctr = centerFromBbox(bbox);

        // 現在の z/h を使用
        const z = parseInt(($("z").value || "25").trim(), 10);
        const h = parseFloat(($("h").value || "0").trim());

        if ([z, h].some((v) => Number.isNaN(v))) {
          setMsg("ズーム/高さが不正です。");
          return;
        }

        // 入力欄も反映
        $("lat").value = String(ctr.lat);
        $("lng").value = String(ctr.lng);

        const space = Space.getSpaceByLocation({ lat: ctr.lat, lng: ctr.lng, alt: h }, z);
        renderAll(space);

        setMsg("GeometryのBBox中心を代表点として計算しました。");

      } catch (e) {
        console.error(e);
        setMsg("Geometryの処理に失敗しました。GeoJSONの内容を確認してください。");
      }
    });

    // サンプル（GeoJSON）
    geomSampleBtnEl.addEventListener("click", () => {
      geometryEl.value = JSON.stringify({
        type: "Polygon",
        coordinates: [[
          [139.760, 35.678],
          [139.760, 35.686],
          [139.772, 35.686],
          [139.772, 35.678],
          [139.760, 35.678]
        ]]
      }, null, 2);
      setMsg("GeoJSONサンプル（Polygon）を挿入しました。");
    });

    // boundingSpaceForGeometry
    geomBoundingBtnEl.addEventListener("click", () => {
      setWarn("");
      const text = (geometryEl.value || "").trim();
      if (!text) {
        setMsg("Geometry（GeoJSON）を入力してください。");
        return;
      }
      const parsed = safeJsonParse(text);
      if (!parsed.ok) {
        setMsg("GeoJSON の解析に失敗しました。");
        return;
      }

      try {
        const g = extractGeometry(parsed.value);
        const minZoom = parseInt((geomMinZoomEl.value || "25").trim(), 10);
        if (Number.isNaN(minZoom)) {
          setMsg("minZoom が不正です。");
          return;
        }

        const space = Space.boundingSpaceForGeometry(g, minZoom);
        boundingListEl.innerHTML = "";
        boundingListEl.appendChild(rowForSpace(space));
        setMsg("boundingSpaceForGeometry を計算しました。");

      } catch (e) {
        console.error(e);
        boundingListEl.innerHTML = "<div class='mini'>エラー</div>";
        setMsg("boundingSpaceForGeometry の計算に失敗しました（GeometryCollectionは非対応です）。");
      }
    });

    // spacesForGeometry
    geomSpacesBtnEl.addEventListener("click", () => {
      setWarn("");
      const text = (geometryEl.value || "").trim();
      if (!text) {
        setMsg("Geometry（GeoJSON）を入力してください。");
        return;
      }
      const parsed = safeJsonParse(text);
      if (!parsed.ok) {
        setMsg("GeoJSON の解析に失敗しました。");
        return;
      }

      try {
        const g = extractGeometry(parsed.value);
        const zoom = parseInt((geomZoomEl.value || "16").trim(), 10);
        if (Number.isNaN(zoom)) {
          setMsg("spacesForGeometry のズームが不正です。");
          return;
        }

        const spaces = Space.spacesForGeometry(g, zoom);

        // 件数が多くなりやすいのでUI安全装置
        const LIMIT = 500;
        spacesCountEl.textContent = String(spaces.length);
        spacesListEl.innerHTML = "";

        if (spaces.length === 0) {
          spacesListEl.innerHTML = "<div class='mini'>0件</div>";
        } else {
          if (spaces.length > LIMIT) {
            setWarn(`spacesForGeometry が ${spaces.length} 件になりました。表示は先頭 ${LIMIT} 件のみです（ズームを下げると減ります）。`);
          }

          spaces.slice(0, LIMIT).forEach((s) => spacesListEl.appendChild(rowForSpace(s)));
        }

        setMsg("spacesForGeometry を計算しました。");

      } catch (e) {
        console.error(e);
        spacesCountEl.textContent = "-";
        spacesListEl.innerHTML = "<div class='mini'>エラー</div>";
        setMsg("spacesForGeometry の計算に失敗しました（GeometryCollectionは非対応です）。");
      }
    });

    // ==========
    // parent(atZoom)
    // ==========
    parentBtnEl.addEventListener("click", () => {
      if (!currentSpace) {
        setMsg("まず何か計算して Space を作ってください。");
        return;
      }
      try {
        const raw = (parentAtZoomEl.value || "").trim();
        const atZoom = raw ? parseInt(raw, 10) : undefined;
        const p = currentSpace.parent(atZoom);
        renderAll(p);
      } catch (e) {
        console.error(e);
        setMsg("parent(atZoom) に失敗しました。atZoomは現在のzoom以下で指定してください。");
      }
    });

    // ==========
    // move / north/south/east/west / up/down
    // ==========
    function withCurrentSpace(fn) {
      if (!currentSpace) {
        setMsg("まず計算して Space を作ってください。");
        return;
      }
      try {
        const next = fn(currentSpace);
        renderAll(next);
      } catch (e) {
        console.error(e);
        setMsg("移動に失敗しました。");
      }
    }

    function getStep() {
      const s = parseInt((moveStepEl.value || "1").trim(), 10);
      return Number.isNaN(s) ? 1 : s;
    }

    btnNorth.addEventListener("click", () => withCurrentSpace((sp) => sp.north(getStep())));
    btnSouth.addEventListener("click", () => withCurrentSpace((sp) => sp.south(getStep())));
    btnEast.addEventListener("click", () => withCurrentSpace((sp) => sp.east(getStep())));
    btnWest.addEventListener("click", () => withCurrentSpace((sp) => sp.west(getStep())));
    btnUp.addEventListener("click", () => withCurrentSpace((sp) => sp.up(getStep())));
    btnDown.addEventListener("click", () => withCurrentSpace((sp) => sp.down(getStep())));

    moveBtnEl.addEventListener("click", () => {
      withCurrentSpace((sp) => {
        const dx = parseInt((moveXEl.value || "0").trim(), 10);
        const dy = parseInt((moveYEl.value || "0").trim(), 10);
        const df = parseInt((moveFEl.value || "0").trim(), 10);
        return sp.move({
          x: Number.isNaN(dx) ? 0 : dx,
          y: Number.isNaN(dy) ? 0 : dy,
          f: Number.isNaN(df) ? 0 : df,
        });
      });
    });

    // ==========
    // contains
    // ==========
    containsBtnEl.addEventListener("click", () => {
      if (!currentSpace) {
        setMsg("まず計算して Space を作ってください。");
        return;
      }

      const s = (containsLngLatEl.value || "").trim();
      if (!s || !s.includes(",")) {
        setMsg("点（lng,lat）をカンマ区切りで入力してください。");
        return;
      }

      const [lngStr, latStr] = s.split(",").map((x) => x.trim());
      const lng = parseFloat(lngStr);
      const lat = parseFloat(latStr);

      if ([lng, lat].some((v) => Number.isNaN(v))) {
        setMsg("点の座標が不正です。");
        return;
      }

      const altRaw = (containsAltEl.value || "").trim();
      const alt = altRaw ? parseFloat(altRaw) : undefined;
      if (altRaw && Number.isNaN(alt)) {
        setMsg("点の高さが不正です。");
        return;
      }

      try {
        const ok = currentSpace.contains({ lng, lat, alt });
        containsResultEl.textContent = ok ? "true（含まれます）" : "false（含まれません）";
        setMsg("contains 判定を実行しました。");
      } catch (e) {
        console.error(e);
        setMsg("contains 判定に失敗しました。");
      }
    });

    // ==========
    // GeoJSON ダウンロード
    // ==========
    downloadGeojsonBtn.addEventListener("click", () => {
      if (!lastGeojsonForDownload) {
        setMsg("ダウンロードできるGeoJSONがありません。");
        return;
      }
      const blob = new Blob([JSON.stringify(lastGeojsonForDownload, null, 2)], { type: "application/geo+json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "space.geojson";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setMsg("GeoJSONをダウンロードしました。");
    });

    // ==========
    // クリア
    // ==========
    clearBtn.addEventListener("click", () => {
      $("lat").value = "";
      $("lng").value = "";
      $("z").value = "25";
      $("h").value = "0";

      idInputEl.value = "";
      geometryEl.value = "";

      zfxyEl.textContent = "-";
      tilehashEl.textContent = "-";
      centerEl.textContent = "-";
      geojsonOutEl.textContent = "-";
      lastGeojsonForDownload = null;

      aroundListEl.innerHTML = "<div class='mini'>未計算</div>";
      parentListEl.innerHTML = "<div class='mini'>未計算</div>";
      childrenListEl.innerHTML = "<div class='mini'>未計算</div>";

      boundingListEl.innerHTML = "<div class='mini'>未計算</div>";
      spacesListEl.innerHTML = "<div class='mini'>未計算</div>";
      spacesCountEl.textContent = "-";

      v3dTbody.innerHTML = `<tr><td colspan="4" class="mini">未計算</td></tr>`;

      containsResultEl.textContent = "-";
      setWarn("");
      setMsg("入力をクリアしました。");
      currentSpace = null;
    });

    // 初期表示
    setMsg("準備完了。入力して計算してください。");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
