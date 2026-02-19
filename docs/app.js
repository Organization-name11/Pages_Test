(() => {
  console.log("[app.js] loaded");

  function start() {
    // --- Library check ---
    if (!window.SpatialId || !window.SpatialId.Space) {
      const m = document.getElementById("msg");
      if (m) m.textContent = "空間IDライブラリが読み込まれていません（./lib/index.umd.js を確認）。";
      console.error("SpatialId.Space not found");
      return;
    }

    // --- Helpers ---
    const $ = (id) => {
      const el = document.getElementById(id);
      if (!el) throw new Error(`Element #${id} not found`);
      return el;
    };

    const toastEl = $("toast");
    let toastTimer = null;

    function toast(msg) {
      toastEl.textContent = msg;
      toastEl.classList.add("show");
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => toastEl.classList.remove("show"), 900);
    }

    async function copyText(text) {
      try {
        await navigator.clipboard.writeText(text);
        toast("コピーしました");
      } catch {
        // fallback
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
        toast("コピーしました");
      }
    }

    function safeNum(v) {
      const n = Number(v);
      return Number.isFinite(n) ? n : NaN;
    }

    function isGeoJSON(obj) {
      return obj && typeof obj === "object" && typeof obj.type === "string";
    }

    function unwrapGeometry(obj) {
      // Accept Geometry / Feature / FeatureCollection
      if (!isGeoJSON(obj)) return null;

      if (obj.type === "Feature") return obj.geometry;
      if (obj.type === "FeatureCollection") {
        // Merge bbox across features by collecting coords and bbox
        // We'll return a pseudo-geometry with a computed bbox in calcRepresentativePoint().
        return obj; // handle specially
      }
      return obj; // Geometry
    }

    function coordEach(geom, fn) {
      // Very small coord walker (supports common types)
      if (!geom) return;

      const t = geom.type;

      if (t === "FeatureCollection") {
        for (const f of (geom.features || [])) {
          if (f && f.geometry) coordEach(f.geometry, fn);
        }
        return;
      }

      if (t === "Feature") {
        coordEach(geom.geometry, fn);
        return;
      }

      const c = geom.coordinates;

      if (t === "Point") fn(c);
      else if (t === "MultiPoint" || t === "LineString") {
        for (const p of c) fn(p);
      } else if (t === "MultiLineString" || t === "Polygon") {
        for (const ring of c) for (const p of ring) fn(p);
      } else if (t === "MultiPolygon") {
        for (const poly of c) for (const ring of poly) for (const p of ring) fn(p);
      }
    }

    function bboxOfGeoJSON(gj) {
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
      let has = false;

      coordEach(gj, (p) => {
        if (!Array.isArray(p) || p.length < 2) return;
        const lng = Number(p[0]);
        const lat = Number(p[1]);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) return;
        has = true;
        minLng = Math.min(minLng, lng);
        minLat = Math.min(minLat, lat);
        maxLng = Math.max(maxLng, lng);
        maxLat = Math.max(maxLat, lat);
      });

      if (!has) return null;
      return { minLng, minLat, maxLng, maxLat };
    }

    function representativePointFromGeoJSON(gj) {
      // Representative point = center of bbox
      const b = bboxOfGeoJSON(gj);
      if (!b) return null;
      return {
        lng: (b.minLng + b.maxLng) / 2,
        lat: (b.minLat + b.maxLat) / 2,
        bbox: b,
      };
    }

    // --- Elements ---
    const Space = window.SpatialId.Space;

    const formEl = $("calc-form");
    const msgEl = $("msg");

    const latEl = $("lat");
    const lngEl = $("lng");
    const zEl = $("z");
    const hEl = $("h");

    const clearBtn = $("clear");
    const zoomPlusBtn = $("zoom-plus");
    const zoomMinusBtn = $("zoom-minus");

    const zfxyOut = $("zfxy");
    const tilehashOut = $("tilehash");
    const centerOut = $("center");
    const bboxOut = $("bbox");
    const originOut = $("origin");

    const aroundListEl = $("around-list");
    const parentListEl = $("parent-list");
    const childrenListEl = $("children-list");

    const geojsonEl = $("geojson");
    const geojsonSampleSel = $("geojson-sample");
    const btnGeojsonSample = $("btn-geojson-sample");
    const btnGeojsonCalc = $("btn-geojson-calc");

    const coverGeojsonEl = $("cover-geojson");
    const btnCoverSample = $("btn-cover-sample");
    const btnCoverClear = $("btn-cover-clear");

    const minZoomEl = $("minZoom");
    const coverZoomEl = $("coverZoom");
    const btnBound = $("btn-bound");
    const btnSpaces = $("btn-spaces");

    const coverMsgEl = $("cover-msg");
    const coverSummaryEl = $("cover-summary");
    const coverListEl = $("cover-list");

    const vizEl = $("viz");

    // Tabs
    const tabButtons = Array.from(document.querySelectorAll(".tab"));
    const panels = Array.from(document.querySelectorAll(".panel"));
    tabButtons.forEach((btn) => {
      btn.addEventListener("click", () => {
        tabButtons.forEach((b) => b.classList.remove("active"));
        panels.forEach((p) => p.classList.remove("active"));
        btn.classList.add("active");
        const id = btn.getAttribute("data-tab");
        const panel = document.getElementById(id);
        if (panel) panel.classList.add("active");
      });
    });

    // Help tooltips (native title-like)
    document.querySelectorAll(".help").forEach((el) => {
      el.addEventListener("click", () => {
        const txt = el.getAttribute("data-help") || "";
        toast(txt);
      });
    });

    // Click-to-copy outputs
    zfxyOut.addEventListener("click", () => {
      const t = zfxyOut.textContent || "";
      if (t && t !== "-") copyText(t);
    });
    tilehashOut.addEventListener("click", () => {
      const t = tilehashOut.textContent || "";
      if (t && t !== "-") copyText(t);
    });
    centerOut.addEventListener("click", () => {
      const t = centerOut.textContent || "";
      if (t && t !== "-") copyText(t);
    });
    bboxOut.addEventListener("click", () => {
      const t = bboxOut.textContent || "";
      if (t && t !== "-") copyText(t);
    });

    // --- Rendering list items ---
    function rowForSpace(space, labelRight = "") {
      const div = document.createElement("div");
      div.className = "list-item";

      const left = document.createElement("div");
      left.innerHTML = `
        <div><strong>${space.zfxyStr.replace(/^\//, "")}</strong></div>
        <div class="mini">zoom=${space.zoom}, tilehash=${space.id}</div>
      `;

      const right = document.createElement("div");
      right.className = "mini";
      right.textContent = labelRight;

      div.appendChild(left);
      if (labelRight) div.appendChild(right);

      div.addEventListener("click", () => {
        // clicking a listed tile will set as current result
        setCurrentSpace(space, "リストから選択");
        toast("このタイルを結果として表示");
      });

      return div;
    }

    // --- Visualization ---
    function clearViz() {
      vizEl.innerHTML = "";
      // background grid (optional light)
      const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      bg.setAttribute("x", "0");
      bg.setAttribute("y", "0");
      bg.setAttribute("width", "800");
      bg.setAttribute("height", "360");
      bg.setAttribute("fill", "#ffffff");
      vizEl.appendChild(bg);

      // subtle border
      const frame = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      frame.setAttribute("x", "10");
      frame.setAttribute("y", "10");
      frame.setAttribute("width", "780");
      frame.setAttribute("height", "340");
      frame.setAttribute("fill", "none");
      frame.setAttribute("stroke", "#e5e7eb");
      frame.setAttribute("stroke-width", "1");
      vizEl.appendChild(frame);

      const t = document.createElementNS("http://www.w3.org/2000/svg", "text");
      t.setAttribute("x", "20");
      t.setAttribute("y", "32");
      t.setAttribute("fill", "#6b7280");
      t.setAttribute("font-size", "12");
      t.textContent = "ここにタイル（矩形）と代表点（●）を表示します";
      vizEl.appendChild(t);
    }

    function polyBounds(coords) {
      // coords: [[lng,lat], ...]
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
      let has = false;
      for (const p of coords) {
        if (!p || p.length < 2) continue;
        const lng = Number(p[0]);
        const lat = Number(p[1]);
        if (!Number.isFinite(lng) || !Number.isFinite(lat)) continue;
        has = true;
        minLng = Math.min(minLng, lng);
        minLat = Math.min(minLat, lat);
        maxLng = Math.max(maxLng, lng);
        maxLat = Math.max(maxLat, lat);
      }
      if (!has) return null;
      return { minLng, minLat, maxLng, maxLat };
    }

    function rectFromSpace(space) {
      // Use tile polygon coords from space.toGeoJSON()
      const gj = space.toGeoJSON();
      const ring = gj && gj.coordinates && gj.coordinates[0];
      if (!ring) return null;
      const b = polyBounds(ring);
      if (!b) return null;
      return { ...b, id: space.id, zfxyStr: space.zfxyStr };
    }

    function computeViewBoxBounds(rects, points) {
      let minLng = Infinity, minLat = Infinity, maxLng = -Infinity, maxLat = -Infinity;
      let has = false;

      for (const r of rects || []) {
        has = true;
        minLng = Math.min(minLng, r.minLng);
        minLat = Math.min(minLat, r.minLat);
        maxLng = Math.max(maxLng, r.maxLng);
        maxLat = Math.max(maxLat, r.maxLat);
      }
      for (const p of points || []) {
        if (!p) continue;
        has = true;
        minLng = Math.min(minLng, p.lng);
        minLat = Math.min(minLat, p.lat);
        maxLng = Math.max(maxLng, p.lng);
        maxLat = Math.max(maxLat, p.lat);
      }

      if (!has) return null;

      // Add padding (in degrees) for visibility
      const padLng = (maxLng - minLng) * 0.08 || 0.01;
      const padLat = (maxLat - minLat) * 0.08 || 0.01;

      return {
        minLng: minLng - padLng,
        minLat: minLat - padLat,
        maxLng: maxLng + padLng,
        maxLat: maxLat + padLat,
      };
    }

    function project(lng, lat, bounds) {
      // map bounds -> SVG inner rect (10..790, 10..350)
      const x0 = 20, y0 = 48;
      const w = 760, h = 292;

      const x = x0 + ((lng - bounds.minLng) / (bounds.maxLng - bounds.minLng)) * w;
      // y is inverted (lat up)
      const y = y0 + (1 - (lat - bounds.minLat) / (bounds.maxLat - bounds.minLat)) * h;
      return { x, y };
    }

    function drawViz({ currentRect, coverRects, points, note }) {
      vizEl.innerHTML = "";

      // background
      const bg = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      bg.setAttribute("x", "0");
      bg.setAttribute("y", "0");
      bg.setAttribute("width", "800");
      bg.setAttribute("height", "360");
      bg.setAttribute("fill", "#ffffff");
      vizEl.appendChild(bg);

      const rectsAll = [
        ...(coverRects || []),
        ...(currentRect ? [currentRect] : []),
      ];
      const b = computeViewBoxBounds(rectsAll, points || []);
      if (!b) {
        clearViz();
        return;
      }

      // frame
      const frame = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      frame.setAttribute("x", "10");
      frame.setAttribute("y", "10");
      frame.setAttribute("width", "780");
      frame.setAttribute("height", "340");
      frame.setAttribute("fill", "none");
      frame.setAttribute("stroke", "#e5e7eb");
      frame.setAttribute("stroke-width", "1");
      vizEl.appendChild(frame);

      // Title line
      const title = document.createElementNS("http://www.w3.org/2000/svg", "text");
      title.setAttribute("x", "20");
      title.setAttribute("y", "28");
      title.setAttribute("fill", "#111827");
      title.setAttribute("font-size", "12");
      title.setAttribute("font-weight", "700");
      title.textContent = note || "可視化";
      vizEl.appendChild(title);

      // Bounds label
      const bl = document.createElementNS("http://www.w3.org/2000/svg", "text");
      bl.setAttribute("x", "20");
      bl.setAttribute("y", "44");
      bl.setAttribute("fill", "#6b7280");
      bl.setAttribute("font-size", "11");
      bl.textContent = `view: lng ${b.minLng.toFixed(4)}..${b.maxLng.toFixed(4)}, lat ${b.minLat.toFixed(4)}..${b.maxLat.toFixed(4)}`;
      vizEl.appendChild(bl);

      // Draw cover rects first (gray)
      for (const r of coverRects || []) {
        const p1 = project(r.minLng, r.maxLat, b);
        const p2 = project(r.maxLng, r.minLat, b);

        const rr = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        rr.setAttribute("x", String(Math.min(p1.x, p2.x)));
        rr.setAttribute("y", String(Math.min(p1.y, p2.y)));
        rr.setAttribute("width", String(Math.abs(p2.x - p1.x)));
        rr.setAttribute("height", String(Math.abs(p2.y - p1.y)));
        rr.setAttribute("fill", "rgba(17, 24, 39, 0.06)");
        rr.setAttribute("stroke", "rgba(17, 24, 39, 0.40)");
        rr.setAttribute("stroke-width", "1");
        vizEl.appendChild(rr);
      }

      // Draw current rect (blue)
      if (currentRect) {
        const p1 = project(currentRect.minLng, currentRect.maxLat, b);
        const p2 = project(currentRect.maxLng, currentRect.minLat, b);

        const rr = document.createElementNS("http://www.w3.org/2000/svg", "rect");
        rr.setAttribute("x", String(Math.min(p1.x, p2.x)));
        rr.setAttribute("y", String(Math.min(p1.y, p2.y)));
        rr.setAttribute("width", String(Math.abs(p2.x - p1.x)));
        rr.setAttribute("height", String(Math.abs(p2.y - p1.y)));
        rr.setAttribute("fill", "rgba(36, 87, 214, 0.10)");
        rr.setAttribute("stroke", "rgba(36, 87, 214, 0.55)");
        rr.setAttribute("stroke-width", "2");
        vizEl.appendChild(rr);
      }

      // Draw points (red)
      for (const p of points || []) {
        const q = project(p.lng, p.lat, b);
        const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        c.setAttribute("cx", String(q.x));
        c.setAttribute("cy", String(q.y));
        c.setAttribute("r", "5");
        c.setAttribute("fill", "rgba(220,38,38,0.90)");
        c.setAttribute("stroke", "rgba(220,38,38,0.60)");
        c.setAttribute("stroke-width", "1");
        vizEl.appendChild(c);
      }
    }

    // --- Current state ---
    let currentSpace = null;
    let lastCoverRects = []; // array of rects from spacesForGeometry
    let lastRepPoint = null; // {lng,lat}
    let lastOrigin = "-";

    // --- Main result rendering ---
    function renderHierarchy(space) {
      // Parent
      try {
        parentListEl.innerHTML = "";
        parentListEl.appendChild(rowForSpace(space.parent(), "parent"));
      } catch (e) {
        console.error(e);
        parentListEl.innerHTML = "<div class='mini'>親の表示でエラー</div>";
      }

      // Children
      try {
        childrenListEl.innerHTML = "";
        const children = space.children();
        if (!children || children.length === 0) {
          childrenListEl.innerHTML = "<div class='mini'>子がありません</div>";
        } else {
          children.forEach((s, idx) => childrenListEl.appendChild(rowForSpace(s, `child ${idx+1}`)));
        }
      } catch (e) {
        console.error(e);
        childrenListEl.innerHTML = "<div class='mini'>子の表示でエラー</div>";
      }

      // Surroundings
      try {
        aroundListEl.innerHTML = "";
        const around = space.surroundings();
        if (!around || around.length === 0) {
          aroundListEl.innerHTML = "<div class='mini'>周辺なし</div>";
        } else {
          around.forEach((s) => aroundListEl.appendChild(rowForSpace(s)));
        }
      } catch (e) {
        console.error(e);
        aroundListEl.innerHTML = "<div class='mini'>周辺の表示でエラー</div>";
      }
    }

    function renderResult(space, originText) {
      zfxyOut.textContent = space.zfxyStr.replace(/^\//, "");
      tilehashOut.textContent = space.id;

      const c = space.center;
      centerOut.textContent = `${c.lng.toFixed(6)}, ${c.lat.toFixed(6)}, ${c.alt}`;

      const gj = space.toGeoJSON();
      const ring = gj.coordinates[0];
      const b = polyBounds(ring);
      if (b) {
        bboxOut.textContent =
          `nw(${b.minLng.toFixed(6)}, ${b.maxLat.toFixed(6)}) / se(${b.maxLng.toFixed(6)}, ${b.minLat.toFixed(6)})`;
      } else {
        bboxOut.textContent = "-";
      }

      originOut.textContent = originText || "-";
    }

    function setCurrentSpace(space, originText) {
      currentSpace = space;
      lastOrigin = originText || "-";

      renderResult(space, lastOrigin);
      renderHierarchy(space);

      // Visualization: current space rect + representative point if any + cover rects if any
      const currentRect = rectFromSpace(space);
      const points = [];
      if (lastRepPoint) points.push(lastRepPoint);
      else points.push({ lng: space.center.lng, lat: space.center.lat });

      drawViz({
        currentRect,
        coverRects: lastCoverRects || [],
        points,
        note: "タイル（青） / 覆い結果（灰） / 代表点（赤）",
      });
    }

    // --- Reset ---
    function resetOutputs() {
      zfxyOut.textContent = "-";
      tilehashOut.textContent = "-";
      centerOut.textContent = "-";
      bboxOut.textContent = "-";
      originOut.textContent = "-";

      aroundListEl.innerHTML = "<div class='mini'>未計算</div>";
      parentListEl.innerHTML = "<div class='mini'>未計算</div>";
      childrenListEl.innerHTML = "<div class='mini'>未計算</div>";

      coverSummaryEl.textContent = "未計算";
      coverListEl.innerHTML = "<div class='mini'>未計算</div>";
      coverMsgEl.textContent = "";

      lastCoverRects = [];
      lastRepPoint = null;
      currentSpace = null;

      clearViz();
    }

    // --- Samples ---
    function sampleGeoJSON(kind) {
      if (kind === "point") {
        return {
          type: "Point",
          coordinates: [139.767125, 35.681236]
        };
      }
      if (kind === "line") {
        return {
          type: "LineString",
          coordinates: [
            [139.7660, 35.6810],
            [139.7700, 35.6820],
            [139.7720, 35.6840]
          ]
        };
      }
      if (kind === "polygon") {
        return {
          type: "Polygon",
          coordinates: [
            [
              [139.764, 35.680],
              [139.772, 35.680],
              [139.772, 35.686],
              [139.764, 35.686],
              [139.764, 35.680]
            ]
          ]
        };
      }
      if (kind === "feature") {
        return {
          type: "Feature",
          properties: { name: "tokyo-station" },
          geometry: {
            type: "Point",
            coordinates: [139.767125, 35.681236]
          }
        };
      }
      // feature collection
      return {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            properties: { id: 1 },
            geometry: { type: "Point", coordinates: [139.767125, 35.681236] }
          },
          {
            type: "Feature",
            properties: { id: 2 },
            geometry: { type: "Point", coordinates: [139.770000, 35.683000] }
          }
        ]
      };
    }

    function sampleCoverage() {
      return {
        type: "Polygon",
        coordinates: [
          [
            [139.760, 35.679],
            [139.775, 35.679],
            [139.775, 35.690],
            [139.760, 35.690],
            [139.760, 35.679]
          ]
        ]
      };
    }

    // --- A. Point calc ---
    formEl.addEventListener("submit", (ev) => {
      ev.preventDefault();

      const lat = safeNum(latEl.value);
      const lng = safeNum(lngEl.value);
      const z = parseInt(zEl.value, 10);
      const alt = safeNum(hEl.value);

      if ([lat, lng, z, alt].some((v) => Number.isNaN(v))) {
        msgEl.textContent = "入力値を確認してください（緯度・経度・ズーム・高さ）。";
        return;
      }
      if (z < 0 || z > 30) {
        msgEl.textContent = "ズームは 0〜30 の範囲で入力してください。";
        return;
      }

      try {
        lastRepPoint = { lng, lat }; // representative is the point itself
        lastCoverRects = []; // keep clean unless user did coverage
        const space = Space.getSpaceByLocation({ lat, lng, alt }, z);
        setCurrentSpace(space, "A: 1点（lat/lng/alt/z）から計算");
        msgEl.textContent = "計算完了。";
      } catch (e) {
        console.error(e);
        msgEl.textContent = "計算中にエラーが発生しました。入力値を確認してください。";
      }
    });

    zoomPlusBtn.addEventListener("click", () => {
      if (!currentSpace) { msgEl.textContent = "先に計算してください。"; return; }
      const nextZoom = currentSpace.zoom + 1;
      if (nextZoom > 30) { msgEl.textContent = "ズーム最大は 30 です。"; return; }
      const c = currentSpace.center;
      const space = Space.getSpaceByLocation({ lat: c.lat, lng: c.lng, alt: c.alt }, nextZoom);
      zEl.value = String(nextZoom);
      setCurrentSpace(space, "A: ズーム変更（+1）");
      msgEl.textContent = `ズームを ${nextZoom} に変更しました。`;
    });

    zoomMinusBtn.addEventListener("click", () => {
      if (!currentSpace) { msgEl.textContent = "先に計算してください。"; return; }
      const nextZoom = currentSpace.zoom - 1;
      if (nextZoom < 0) { msgEl.textContent = "ズーム最小は 0 です。"; return; }
      const c = currentSpace.center;
      const space = Space.getSpaceByLocation({ lat: c.lat, lng: c.lng, alt: c.alt }, nextZoom);
      zEl.value = String(nextZoom);
      setCurrentSpace(space, "A: ズーム変更（-1）");
      msgEl.textContent = `ズームを ${nextZoom} に変更しました。`;
    });

    clearBtn.addEventListener("click", () => {
      latEl.value = "";
      lngEl.value = "";
      zEl.value = "25";
      hEl.value = "0";
      geojsonEl.value = "";
      coverGeojsonEl.value = "";
      msgEl.textContent = "クリアしました。";
      resetOutputs();
    });

    // --- B. GeoJSON calc ---
    btnGeojsonSample.addEventListener("click", () => {
      const kind = geojsonSampleSel.value;
      geojsonEl.value = JSON.stringify(sampleGeoJSON(kind), null, 2);
      toast("サンプルを挿入しました");
    });

    btnGeojsonCalc.addEventListener("click", () => {
      const txt = (geojsonEl.value || "").trim();
      if (!txt) {
        toast("GeoJSONを入力してください");
        return;
      }

      let obj;
      try {
        obj = JSON.parse(txt);
      } catch (e) {
        console.error(e);
        toast("GeoJSONのJSON解析に失敗しました");
        return;
      }

      const z = parseInt(zEl.value, 10);
      const alt = safeNum(hEl.value);
      if (!Number.isFinite(z) || z < 0 || z > 30 || Number.isNaN(alt)) {
        toast("Aの入力（z / alt）を確認してください");
        return;
      }

      const rep = representativePointFromGeoJSON(obj);
      if (!rep) {
        toast("GeoJSONの座標を読み取れませんでした");
        return;
      }

      const { lng, lat } = rep;

      // reflect into A inputs for transparency
      latEl.value = String(lat);
      lngEl.value = String(lng);

      try {
        lastRepPoint = { lng, lat };
        // keep coverage rects as-is (user may want to compare)
        const space = Space.getSpaceByLocation({ lat, lng, alt }, z);
        setCurrentSpace(space, "B: GeoJSON → BBox中心（代表点）で計算");
        msgEl.textContent = "GeoJSONから計算完了。";
      } catch (e) {
        console.error(e);
        msgEl.textContent = "GeoJSON計算中にエラーが発生しました。";
      }
    });

    // --- C. Coverage ---
    btnCoverSample.addEventListener("click", () => {
      coverGeojsonEl.value = JSON.stringify(sampleCoverage(), null, 2);
      toast("Coverage用サンプルを挿入しました");
    });

    btnCoverClear.addEventListener("click", () => {
      coverGeojsonEl.value = "";
      coverMsgEl.textContent = "Coverage入力をクリアしました。";
    });

    function parseCoverageGeoJSON() {
      const txt = (coverGeojsonEl.value || "").trim();
      if (!txt) return { error: "Coverage用GeoJSONを入力してください" };
      let obj;
      try { obj = JSON.parse(txt); }
      catch { return { error: "Coverage用GeoJSONのJSON解析に失敗しました" }; }
      if (!isGeoJSON(obj)) return { error: "GeoJSON形式ではないようです（typeがありません）" };
      return { obj };
    }

    btnBound.addEventListener("click", () => {
      const { obj, error } = parseCoverageGeoJSON();
      if (error) { coverMsgEl.textContent = error; return; }

      const minZoom = parseInt(minZoomEl.value, 10);
      if (!Number.isFinite(minZoom) || minZoom < 0 || minZoom > 30) {
        coverMsgEl.textContent = "minZoom は 0〜30 の範囲で入力してください。";
        return;
      }

      try {
        const space = Space.boundingSpaceForGeometry(obj, minZoom);

        // coverage output = single
        coverSummaryEl.textContent = `boundingSpaceForGeometry: 1枚（minZoom=${minZoom}）`;
        coverListEl.innerHTML = "";
        coverListEl.appendChild(rowForSpace(space, "cover-one"));

        // for viz: cover rect = the one tile
        lastCoverRects = [rectFromSpace(space)].filter(Boolean);

        // set also as current (so user sees it)
        lastRepPoint = representativePointFromGeoJSON(obj)?.lng != null
          ? { lng: representativePointFromGeoJSON(obj).lng, lat: representativePointFromGeoJSON(obj).lat }
          : null;

        setCurrentSpace(space, "C-1: 1枚で覆う（boundingSpaceForGeometry）");
        coverMsgEl.textContent = "計算完了。";
      } catch (e) {
        console.error(e);
        coverMsgEl.textContent = "計算中にエラーが発生しました。";
      }
    });

    btnSpaces.addEventListener("click", () => {
      const { obj, error } = parseCoverageGeoJSON();
      if (error) { coverMsgEl.textContent = error; return; }

      const zoom = parseInt(coverZoomEl.value, 10);
      if (!Number.isFinite(zoom) || zoom < 0 || zoom > 30) {
        coverMsgEl.textContent = "zoom は 0〜30 の範囲で入力してください。";
        return;
      }

      // safety guard: prevent freezing
      if (zoom >= 24) {
        coverMsgEl.textContent = "zoomが高すぎてタイル数が増えすぎる可能性があります（まずは 16〜20 を推奨）。";
        return;
      }

      try {
        const spaces = Space.spacesForGeometry(obj, zoom) || [];
        const n = spaces.length;

        coverSummaryEl.textContent = `spacesForGeometry: ${n}枚（zoom=${zoom}）`;
        coverListEl.innerHTML = "";

        if (n === 0) {
          coverListEl.innerHTML = "<div class='mini'>結果なし</div>";
          lastCoverRects = [];
          coverMsgEl.textContent = "結果が0件でした。";
          return;
        }

        // limit list rendering to keep UI responsive
        const MAX_LIST = 200;
        const showSpaces = spaces.slice(0, MAX_LIST);
        showSpaces.forEach((s, idx) => coverListEl.appendChild(rowForSpace(s, `#${idx+1}`)));
        if (n > MAX_LIST) {
          const note = document.createElement("div");
          note.className = "mini";
          note.textContent = `表示は先頭 ${MAX_LIST} 件まで（全 ${n} 件）。`;
          coverListEl.appendChild(note);
        }

        // build cover rects for viz (limit too)
        lastCoverRects = showSpaces.map(rectFromSpace).filter(Boolean);

        // Do not forcibly overwrite currentSpace; but if none, set first
        if (!currentSpace) {
          lastRepPoint = representativePointFromGeoJSON(obj)?.lng != null
            ? { lng: representativePointFromGeoJSON(obj).lng, lat: representativePointFromGeoJSON(obj).lat }
            : null;
          setCurrentSpace(spaces[0], "C-2: 分割して覆う（spacesForGeometry）先頭タイル");
        } else {
          // redraw viz keeping current
          const currentRect = rectFromSpace(currentSpace);
          const points = [];
          if (lastRepPoint) points.push(lastRepPoint);
          else points.push({ lng: currentSpace.center.lng, lat: currentSpace.center.lat });

          drawViz({
            currentRect,
            coverRects: lastCoverRects,
            points,
            note: "タイル（青） / 覆い結果（灰） / 代表点（赤）",
          });
        }

        coverMsgEl.textContent = "計算完了。";
      } catch (e) {
        console.error(e);
        coverMsgEl.textContent = "計算中にエラーが発生しました。";
      }
    });

    // Initial state
    resetOutputs();
    msgEl.textContent = "準備完了。A/B/C いずれかを実行してください。";
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
