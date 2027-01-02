"use strict";
// Estimate the desk from the edge of the photo. Use chroma and luminance
// separately so soft shadows stay on the paper, including inside handles.
function deskLabels(data, w, h) {
  const edge = [[], [], []],
    n = w * h,
    labels = new Uint8Array(n);
  for (let i = 0; i < n; i += 3) {
    const x = i % w,
      y = Math.floor(i / w);
    if (x > w * 0.04 && x < w * 0.96 && y > h * 0.04 && y < h * 0.96) continue;
    for (let c = 0; c < 3; c++) edge[c].push(data[4 * i + c]);
  }
  const [r, g, b] = edge.map((a) => a.sort((a, b) => a - b)[a.length >> 1]);
  const base = r + g + b;
  let noise = 0;
  for (let i = 0; i < n; i++) {
    const R = data[4 * i],
      G = data[4 * i + 1],
      B = data[4 * i + 2],
      total = R + G + B;
    const scale = total / Math.max(base, 1);
    const color = Math.max(
      Math.abs(R - r * scale),
      Math.abs(G - g * scale),
      Math.abs(B - b * scale),
    );
    labels[i] = +(
      color > 33 || Math.abs(total - base) > Math.max(140, base * 0.52)
    );
    if (i % w === 0 || i % w === w - 1 || i < w || i >= n - w)
      noise += labels[i];
  }
  return { labels, noisy: noise > 0.32 * (2 * w + 2 * h) };
}
// Group contiguous pixels by instance. Keep large holes, trace the outside
// perimeter for the scissors, and keep the actual mask for the sticker.
function regions(labels, w, h) {
  const queue = new Int32Array(w * h),
    seen = new Uint8Array(w * h),
    groups = [];
  for (let start = 0; start < labels.length; start++) {
    if (!labels[start] || seen[start]) continue;
    let left = w,
      top = h,
      right = 0,
      bottom = 0,
      end = 1;
    queue[0] = start;
    seen[start] = 1;
    for (let j = 0; j < end; j++) {
      const i = queue[j],
        x = i % w,
        y = Math.floor(i / w);
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
      for (const k of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (!seen[k] && labels[k] === labels[start]) {
          seen[k] = 1;
          queue[end++] = k;
        }
      }
    }
    if (
      end < w * h * 0.006 ||
      end > w * h * 0.86 ||
      right - left < 10 ||
      bottom - top < 10
    )
      continue;
    groups.push({
      left,
      top,
      width: right - left + 1,
      height: bottom - top + 1,
      pixels: queue.slice(0, end),
    });
  }
  return groups
    .sort((a, b) => b.pixels.length - a.pixels.length)
    .slice(0, 12)
    .sort((a, b) => a.left - b.left);
}
function paperShape(group, w, cleanup = true) {
  const { width: W, height: H, left, top, pixels } = group,
    m = canvas(W, H);
  const px = m.createImageData(W, H);
  for (const i of pixels)
    px.data[4 * ((Math.floor(i / w) - top) * W + (i % w) - left) + 3] = 255;
  if (cleanup) {
    // Bridge thin gaps caused by highlights and metal joints.
    for (const stride of [1, W]) {
      for (let i = 0; i < W * H; i++) {
        if (!px.data[4 * i + 3] || px.data[4 * (i + stride) + 3]) continue;
        for (let k = 2; k <= Math.min(14, Math.ceil(W * 0.045)); k++) {
          if (stride === 1 && (i % W) + k >= W) break;
          if (!px.data[4 * (i + k * stride) + 3]) continue;
          for (let j = 1; j < k; j++) px.data[4 * (i + j * stride) + 3] = 255;
          break;
        }
      }
    }
    // Fill pinholes from lettering inside the object, not open space around it.
    const seen = new Uint8Array(W * H);
    for (let i = 0; i < seen.length; i++) {
      if (seen[i] || px.data[4 * i + 3]) continue;
      const queue = [i];
      seen[i] = 1;
      let edge = false;
      for (let j = 0; j < queue.length; j++) {
        const p = queue[j],
          x = p % W;
        if (!x || x === W - 1 || p < W || p >= W * (H - 1)) edge = true;
        for (const k of [
          x ? p - 1 : -1,
          x < W - 1 ? p + 1 : -1,
          p - W,
          p + W,
        ]) {
          if (seen[k] === 0 && !px.data[4 * k + 3]) {
            seen[k] = 1;
            queue.push(k);
          }
        }
      }
      // A printed panel can resemble the desk (e.g. a portrait on an ID).
      // Extend filling only on dense, card-like silhouettes, never open gaps.
      const panel =
        pixels.length > W * H * 0.49 &&
        pixels.length + queue.length > W * H * 0.68 &&
        queue.length < W * H * 0.22;
      if (!edge && (panel || queue.length < pixels.length * 0.12))
        for (const p of queue) px.data[4 * p + 3] = 255;
    }
  }
  m.putImageData(px, 0, 0);
  // Walk edges clockwise with solid pixels to the right.
  let x = (pixels[0] % w) - left,
    y = 0,
    d = 0;
  const first = x,
    coords = [],
    inside = (a, b) =>
      a >= 0 && b >= 0 && a < W && b < H && px.data[(b * W + a) * 4 + 3];
  const dx = [1, 0, -1, 0],
    dy = [0, 1, 0, -1];
  do {
    coords.push([x, y]);
    x += dx[d];
    y += dy[d];
    const neighbors = [
      inside(x, y),
      inside(x - 1, y),
      inside(x - 1, y - 1),
      inside(x, y - 1),
    ];
    if (neighbors[(d + 3) % 4]) d = (d + 3) % 4;
    else if (!neighbors[d]) d = (d + 1) % 4;
  } while ((y || x !== first) && coords.length < 4 * W * H);
  const step = Math.max(2, Math.floor(coords.length / 120));
  const path =
    coords
      .filter((_, i) => i % step === 0)
      .map(([x, y], i) => (i ? "L" : "M") + (left + x) + " " + (top + y))
      .join("") + "Z";
  return { path, mask: m.canvas };
}
// Small local nearest-example vocabulary. Unknown items remain editable.
// Descriptors summarize silhouette, aspect ratio and mean colour, never identity.
async function signature(src) {
  const im = await image(src),
    c = canvas(24, 24);
  c.drawImage(im, 0, 0, 24, 24);
  const a = c.getImageData(0, 0, 24, 24).data,
    v = [Math.log(im.width / im.height), 0, 0, 0, 0, 0];
  for (let i = 0; i < a.length; i += 4) {
    if (a[i + 3] < 120) continue;
    v[1]++;
    for (let k = 0; k < 3; k++) v[k + 2] += a[i + k];
    const x = (i / 4) % 24,
      y = Math.floor(i / 96);
    if (x >= 7 && x < 17 && y >= 6 && y < 13) v[5]++;
  }
  for (let k = 2; k <= 4; k++) v[k] /= 255 * Math.max(1, v[1]);
  v[1] /= 576;
  v[5] /= 70;
  return v;
}
// Measured from the three synthetic reference cutouts in tests/fixtures/stickers.
const examples = [
  { name: "笔记本", features: [-0.337, 0.705, 0.522, 0.337, 0.251, 1] },
  { name: "耳机", features: [-0.121, 0.549, 0.344, 0.363, 0.333, 0.043] },
  { name: "学生证", features: [0.299, 0.701, 0.647, 0.717, 0.671, 1] },
];
function closest(v, choices, limit) {
  let result;
  for (const example of choices) {
    const dist = Math.hypot(
      ...v.map(
        (n, i) => (n - example.features[i]) * [0.55, 1, 0.8, 0.8, 0.8, 0.55][i],
      ),
    );
    if (dist < limit) {
      limit = dist;
      result = example;
    }
  }
  return result;
}
// A grid contains only class indices. Preserve the model's holes, even on
// dense objects. Desk colour cleanup is inappropriate for semantic masks.
function unpackGrid(grid) {
  const { width: w, height: h, data } = grid;
  if (
    !Number.isInteger(w) ||
    !Number.isInteger(h) ||
    w < 1 ||
    h < 1 ||
    w * h > 2200000 ||
    typeof data !== "string"
  )
    throw Error("无效的轮廓");
  const ids = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  if (ids.length !== w * h) throw Error("轮廓尺寸不符");
  return { w, h, groups: regions(ids, w, h) };
}
function wholeObject(g, w, h) {
  const sides =
    +(g.left <= 1) +
    +(g.top <= 1) +
    +(g.left + g.width >= w - 1) +
    +(g.top + g.height >= h - 1);
  return sides < 3 && g.width * g.height < w * h * 0.82;
}
function overlap(a, b) {
  const dx =
    Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
  const dy =
    Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return (
    (Math.max(0, dx) * Math.max(0, dy)) /
    Math.min(a.width * a.height, b.width * b.height)
  );
}
function cropPhoto(im, [x, y, width, height]) {
  const c = canvas(width, height);
  c.drawImage(im, x, y, width, height, 0, 0, width, height);
  return c.canvas.toDataURL("image/jpeg", 0.94);
}
async function visionGrid(src) {
  return unpackGrid(await bridge("instances", { image: src.split(",")[1] }));
}
// Overlapping windows let a smaller item become foreground. Never accept a
// shape truncated by an internal tile boundary or double count an existing item.
async function rescan(im, grid, live) {
  const { w, h, groups } = grid;
  const start = performance.now();
  const tw = Math.round(im.width * 0.62),
    th = Math.round(im.height * 0.62);
  for (const [ox, oy] of [
    [0, 0],
    [im.width - tw, 0],
    [0, im.height - th],
    [im.width - tw, im.height - th],
  ]) {
    if (!live() || performance.now() - start > 2400 || groups.length >= 10)
      break;
    let tile;
    try {
      tile = await visionGrid(cropPhoto(im, [ox, oy, tw, th]));
    } catch {
      continue;
    }
    for (const g of tile.groups) {
      if (
        g.left < 2 ||
        g.top < 2 ||
        g.left + g.width > tile.w - 2 ||
        g.top + g.height > tile.h - 2
      )
        continue;
      const x0 = Math.round((w * ox) / im.width),
        y0 = Math.round((h * oy) / im.height);
      const x1 = Math.round((w * (ox + tw)) / im.width),
        y1 = Math.round((h * (oy + th)) / im.height);
      const sx = (x1 - x0) / tile.w,
        sy = (y1 - y0) / tile.h;
      const left = x0 + Math.round(g.left * sx),
        top = y0 + Math.round(g.top * sy);
      const box = {
        left,
        top,
        width: Math.round(g.width * sx),
        height: Math.round(g.height * sy),
      };
      if (groups.some((a) => overlap(a, box) > 0.48)) continue;
      const mask = new Uint8Array(w * h);
      for (const i of g.pixels) {
        const x = i % tile.w,
          y = Math.floor(i / tile.w);
        for (
          let row = y0 + Math.round(y * sy);
          row < y0 + Math.round((y + 1) * sy);
          row++
        )
          mask.fill(
            1,
            row * w + x0 + Math.round(x * sx),
            row * w + x0 + Math.round((x + 1) * sx),
          );
      }
      const match = regions(mask, w, h)[0];
      if (match && groups.length < 12) groups.push(match);
    }
  }
  groups.sort((a, b) => a.left - b.left);
}
async function findPieces(im, src, library, live = () => true, force = false) {
  const scale = Math.min(1, 850 / Math.max(im.width, im.height));
  let w = Math.max(1, Math.round(im.width * scale)),
    h = Math.max(1, Math.round(im.height * scale));
  const c = canvas(w, h);
  c.drawImage(im, 0, 0, w, h);
  const desk = deskLabels(c.getImageData(0, 0, w, h).data, w, h);
  const raw = regions(desk.labels, w, h);
  let groups = raw.filter((g) => wholeObject(g, w, h)),
    method = "desk";
  const uncertain =
    force ||
    desk.noisy ||
    groups.length !== raw.length ||
    groups.length < 2 ||
    groups.length > 6 ||
    groups.some(
      (g) =>
        g.pixels.length < g.width * g.height * 0.28 ||
        g.left <= 1 ||
        g.top <= 1 ||
        g.left + g.width >= w - 1 ||
        g.top + g.height >= h - 1,
    );
  if (uncertain && (native || localGrid)) {
    try {
      let grid;
      if (native) {
        grid = await visionGrid(src).catch(() => ({ w, h, groups: [] }));
        grid.groups = grid.groups.filter((g) => wholeObject(g, grid.w, grid.h));
        if (grid.groups.length < 3 || force) await rescan(im, grid, live);
      } else {
        const response = await fetch("/instances", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ image: src.split(",")[1] }),
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error("无法读取轮廓");
        grid = unpackGrid(await response.json());
      }
      if (grid.groups.length) {
        ({ groups, w, h } = grid);
        method = native ? "vision" : "sam";
      }
    } catch {
      /* Offline fallback still allows local box selection. */
    }
  }
  if (method === "desk" && desk.noisy) groups = [];
  const known = [];
  for (const item of library.filter((x) => x.sticker).slice(-36)) {
    try {
      known.push({ item, features: await signature(item.sticker) });
    } catch {}
  }
  const pieces = [];
  for (const g of groups) {
    if (!live()) break;
    const { path, mask } = paperShape(g, w, method === "desk");
    const { left, top, width, height } = g;
    const cutout = canvas(width, height);
    cutout.drawImage(
      im,
      (left * im.width) / w,
      (top * im.height) / h,
      (width * im.width) / w,
      (height * im.height) / h,
      0,
      0,
      width,
      height,
    );
    cutout.globalCompositeOperation = "destination-in";
    cutout.drawImage(mask, 0, 0);
    const sticker = await border(cutout.canvas.toDataURL());
    const v = await signature(sticker);
    const hint = closest(v, known, 0.16)?.item;
    const name =
      hint?.name ||
      (method === "desk" ? closest(v, examples, 0.29)?.name : null) ||
      "物品 " + (pieces.length + 1);
    pieces.push({
      name,
      hint,
      sticker,
      path,
      point: { x: (left + width / 2) / w, y: (top + height / 2) / h },
      ratio: (1.15 * Math.max(width, height)) / Math.min(w, h),
    });
  }
  return { pieces, w, h, method };
}

// Every action below operates on a temporary selection until the single save.
async function cutPage(src, request, force = false) {
  const started = performance.now();
  const live = () => token === request && sheet.open && photo === src;
  const fallback = '<button id="hand" class="secondary full">手动剪贴</button>';
  popup(
    "剪下随身物品",
    '<div class="cut-photo scanning"><img alt="桌面照片" src="' +
      src +
      '"></div><p role="status">正在找物品轮廓…</p>' +
      fallback,
  );
  const manual = () => {
    ++token;
    point = sticker = null;
    capture();
  };
  $("hand").onclick = manual;
  const im = await image(src);
  const library = state.items.filter((x) => !list().some((y) => y.id === x.id));
  const { pieces, w, h, method } = await findPieces(
    im,
    src,
    library,
    live,
    force,
  );
  if (!live()) return;
  const elapsed = ((performance.now() - started) / 1000).toFixed(1);
  let attempt = 0;
  function refine() {
    const run = ++attempt;
    const current = () => live() && run === attempt;
    popup(
      "补剪一件",
      `<p>用手指框住整件物品，也可以轻点物品中心。尽量避开旁边的东西。</p>
    <div class="scene detail-scene"><img id="detail" draggable="false" src="${src}" alt="在照片上框选物品"><div class="window"></div></div>
    <p class="focus-tip" role="status">${available ? "只在选中的范围内重新找轮廓。" : "框好后，直接剪下选中的区域。"}</p>
    ${available ? '<button class="primary full" id="isolate" disabled>智能剪贴</button>' : ""}
    <button id="detailBox" class="secondary full" disabled>按方框剪贴</button>
    <button class="full" id="resumeCut">返回剪贴</button>`,
    );
    const detail = $("detail"),
      frame = sheet.querySelector(".window");
    let start, rect;
    const xy = (e) => {
      const r = detail.getBoundingClientRect();
      const clamp = (v) => Math.max(0, Math.min(1, v));
      return [
        clamp((e.clientX - r.left) / r.width),
        clamp((e.clientY - r.top) / r.height),
      ];
    };
    function show(to) {
      let [x, y] = start,
        [u, v] = to;
      const side = 0.38 * Math.min(im.width, im.height);
      if (
        Math.abs(u - x) * detail.width < 8 ||
        Math.abs(v - y) * detail.height < 8
      ) {
        u = Math.min(1, x + side / (2 * im.width));
        v = Math.min(1, y + side / (2 * im.height));
        x = Math.max(0, x - side / (2 * im.width));
        y = Math.max(0, y - side / (2 * im.height));
      }
      const l = Math.min(x, u),
        t = Math.min(y, v),
        rw = Math.abs(x - u),
        rh = Math.abs(y - v);
      rect = [
        Math.floor(l * im.width),
        Math.floor(t * im.height),
        Math.max(1, Math.round(rw * im.width)),
        Math.max(1, Math.round(rh * im.height)),
      ];
      frame.style.cssText = `display:block;left:${100 * l}%;top:${100 * t}%;width:${100 * rw}%;height:${100 * rh}%`;
      for (const id of ["isolate", "detailBox"])
        if ($(id)) $(id).disabled = false;
    }
    detail.onpointerdown = (e) => {
      if (!e.isPrimary) return;
      detail.setPointerCapture(e.pointerId);
      start = xy(e);
      show(start);
    };
    detail.onpointermove = (e) => {
      if (start && e.isPrimary) show(xy(e));
    };
    detail.onpointerup = (e) => {
      if (start && e.isPrimary) {
        show(xy(e));
        start = null;
      }
    };
    detail.onpointercancel = () => {
      start = null;
    };
    $("resumeCut").onclick = draw;
    async function isolate(smart) {
      if (!current() || !rect) return;
      const [left, top, rw, rh] = rect;
      const center = {
        x: (left + rw / 2) / im.width,
        y: (top + rh / 2) / im.height,
      };
      const box = cropPhoto(im, rect);
      popup(
        "补剪一件",
        '<p role="status">正在剪下这件物品…</p><button id="resumeCut" class="full">返回剪贴</button>',
      );
      $("resumeCut").onclick = draw;
      let candidates;
      try {
        const masks = smart ? await cut(box, { x: 0.5, y: 0.5 }, true) : [box];
        if (!current()) return;
        candidates = await Promise.all(masks.map(border));
      } catch {
        if (!current()) return;
        popup(
          "再试一次",
          '<p>没看清这个轮廓。可以把框留宽一点，或直接剪下框内的照片。</p><button class="primary full" id="retryCut">重新框选</button><button class="secondary full" id="detailBox">按方框剪贴</button><button class="full" id="resumeCut">返回剪贴</button>',
        );
        $("detailBox").onclick = () => isolate(false);
        $("retryCut").onclick = refine;
        $("resumeCut").onclick = draw;
        return;
      }
      if (!current()) return;
      const x = center.x * w,
        y = center.y * h;
      const ctx = canvas(1, 1);
      const prior = pieces.find((p) =>
        ctx.isPointInPath(new Path2D(p.path), x, y),
      );
      const r = Math.min((rw / im.width) * w, (rh / im.height) * h) * 0.24;
      const path = `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
      popup(
        "剪好了吗？",
        `<img class="preview" src="${candidates[0]}" alt="补剪预览">
       ${candidates.length > 1 ? '<div class="outlines" role="group" aria-label="选完整的轮廓">' + candidates.map((c, i) => `<button aria-pressed="${i === 0}" aria-label="轮廓 ${i + 1}"><img src="${c}" alt=""></button>`).join("") + "</div>" : ""}
       <p>${prior ? "这枚贴纸会替换原来的「" + esc(prior.name) + "」，其余贴纸不变。" : "这枚贴纸会和之前剪好的放在一起。"}</p>
       <button id="keepCut" class="primary full">${prior ? "替换这一件" : "放进贴纸里"}</button>
       <div class="between"><button id="retryCut">重新框选</button><button id="resumeCut">返回剪贴</button></div>`,
      );
      let choice = 0;
      const options = [...sheet.querySelectorAll(".outlines button")];
      options.forEach(
        (el, i) =>
          (el.onclick = () => {
            choice = i;
            sheet.querySelector(".preview").src = candidates[i];
            options.forEach((o, j) =>
              o.setAttribute("aria-pressed", String(i === j)),
            );
          }),
      );
      $("retryCut").onclick = refine;
      $("resumeCut").onclick = draw;
      $("keepCut").onclick = () => {
        if (!current()) return;
        const part = {
          path,
          sticker: candidates[choice],
          picked: true,
          point: center,
          ratio: (1.12 * Math.max(rw, rh)) / Math.min(im.width, im.height),
        };
        if (prior) Object.assign(prior, part);
        else pieces.push({ ...part, name: "物品 " + (pieces.length + 1) });
        draw();
      };
    }
    if ($("isolate")) $("isolate").onclick = () => isolate(true);
    $("detailBox").onclick = () => isolate(false);
  }
  const chosen = () => pieces.filter((p) => p.picked);
  function draw() {
    ++attempt;
    if (!pieces.length) {
      popup(
        "框出想带走的物品",
        '<p>没看清轮廓，可以一件件框选，也可以手写名称。</p><button id="refine" class="primary full">框选物品</button>' +
          fallback +
          sub("photo", "重选照片") +
          btn("add", "手写添加"),
      );
      $("hand").onclick = manual;
      $("refine").onclick = refine;
      return;
    }
    popup(
      "剪下随身物品",
      `<section class="clipping" data-method="${method}">
    <p>点轮廓剪下，再点放回。</p>
    <div class="between cut-tools"><button id="refine" class="secondary">补剪一件</button><small>${method === "vision" ? "Vision" : method === "sam" ? "SAM 2" : "桌面轮廓"} · ${elapsed} 秒</small>
    ${!force && method === "desk" && (native || localGrid) ? '<button id="rescan">再找一遍</button>' : ""}</div>
    <div class="cut-photo"><img src="${src}" alt="桌面照片">
     <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
     ${pieces.map((p, i) => `<path role="button" tabindex="0" aria-label="剪下${esc(p.name)}" data-piece="${i}" d="${p.path}"/>`).join("")}</svg>
    </div>
    <div class="between"><h3 aria-live="polite" id="count"></h3><button id="every" class="red"></button></div>
    <div id="tray"></div>
    <button class="primary full" id="review">整理贴纸</button>
    <div class="between"><button id="hand">手动剪贴</button>${btn("photo", "重选照片")}</div>
    </section>`,
    );
    const paths = Array.from(sheet.querySelectorAll("[data-piece]"));
    function redraw() {
      const selected = chosen();
      $("count").textContent =
        "已剪下 " + selected.length + " / " + pieces.length + " 件";
      $("review").disabled = !selected.length;
      if ($("rescan")) $("rescan").hidden = selected.length > 0 || attempt > 1;
      $("every").textContent =
        selected.length === pieces.length ? "全部放回" : "全部剪下";
      paths.forEach((path, i) =>
        path.setAttribute("aria-pressed", String(!!pieces[i].picked)),
      );
      $("tray").innerHTML = selected.length
        ? selected
            .map(
              (p) =>
                `<button aria-label="放回${esc(p.name)}">${thumb(p)}<small>${esc(p.name)}</small></button>`,
            )
            .join("")
        : "<span>把今天带的东西贴在这里</span>";
      [...$("tray").children].forEach((el, i) => {
        if (selected[i])
          el.onclick = () => {
            selected[i].picked = false;
            redraw();
          };
      });
    }
    function select(set, value) {
      const adding = set.filter((p) => value && !p.picked);
      set.forEach((p) => (p.picked = value));
      redraw();
      if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      adding.forEach((p, i) => {
        const path = paths[pieces.indexOf(p)],
          target = $("tray").children[chosen().indexOf(p)].querySelector("img");
        fly(path, target, Math.min(i, 4) * 100);
      });
    }
    paths.forEach((path, i) => {
      const toggle = () => select([pieces[i]], !pieces[i].picked);
      path.onclick = toggle;
      path.onkeydown = (e) => {
        if (["Enter", " "].includes(e.key)) {
          e.preventDefault();
          toggle();
        }
      };
    });
    $("every").onclick = () =>
      select(pieces, chosen().length !== pieces.length);
    $("refine").onclick = refine;
    if ($("rescan")) {
      $("rescan").onclick = () => cutPage(src, ++token, true).catch(error);
      $("rescan").hidden = chosen().length > 0;
    }
    $("review").onclick = review;
    $("hand").onclick = manual;
    redraw();
  }
  function review() {
    const selected = chosen();
    popup(
      "今天带了这些",
      `<p>共 ${selected.length} 件 · 点名称修改，重要物品点星。</p>
   <section class="proof">${selected
     .map(
       (p) => `<div class="line">${thumb(p)}
    <div class="grow"><input aria-label="物品名称" maxlength="25" value="${esc(p.name)}">
    ${library.length ? `<select aria-label="关联已有物品"><option value="">新物品</option>${library.map((x) => `<option value="${esc(x.id)}">${p.hint === x ? "可能是 · " : ""}${esc(x.name)}</option>`).join("")}</select>` : ""}</div>
    <button aria-label="标为重要" class="star"></button></div>`,
     )
     .join("")}</section>
    <button class="primary full" id="paste">${state.current ? "补进手账" : state.draft.length ? "加入已有清单" : "贴进手账，开始守护"}</button>
    <button id="backcut" class="full">返回剪贴</button>`,
    );
    const rows = Array.from(sheet.querySelectorAll(".proof .line"));
    rows.forEach((row, i) => {
      const p = selected[i],
        input = row.querySelector("input"),
        link = row.querySelector("select"),
        star = row.querySelector(".star");
      const refresh = () => {
        star.textContent = p.important ? "★" : "☆";
        star.setAttribute("aria-pressed", String(!!p.important));
      };
      refresh();
      star.onclick = () => {
        p.important = !p.important;
        refresh();
      };
      input.oninput = () => (p.name = input.value);
      if (link) {
        link.value = p.link || "";
        link.onchange = () => {
          p.link = link.value;
          const old = library.find((x) => x.id === p.link);
          if (old) {
            input.value = p.name = old.name;
            p.important = old.important;
            refresh();
          }
        };
      }
    });
    $("backcut").onclick = draw;
    $("paste").onclick = async () => {
      if (!live() || saving) return;
      const ids = new Set();
      try {
        const events = selected.map((p) => {
          const id = p.link || uid();
          if (ids.has(id)) throw Error("同一件已有物品只能选一次。");
          ids.add(id);
          const name = p.name.trim();
          if (!name) throw Error("请给每件物品填上名称。");
          return {
            kind: "add",
            item: {
              id,
              name,
              important: !!p.important,
              source: src,
              point: p.point,
              sticker: p.sticker,
              taken: Date.now(),
              crop: crop(im, p.point, p.ratio, 500),
            },
          };
        });
        const fresh = !state.current && !state.draft.length;
        toList();
        await save(...events);
        window.scrollTo(0, 0);
        if (fresh && !state.current) await action("begin");
      } catch (e) {
        error(e);
      }
    };
  }
  draw();
}
function fly(path, target, delay) {
  const host = sheet.querySelector(".cut-photo"),
    a = path.getBoundingClientRect(),
    b = target.getBoundingClientRect();
  const frame = host.getBoundingClientRect(),
    svg = path.ownerSVGElement.viewBox.baseVal;
  const scissors = document.createElement("span");
  scissors.className = "snip";
  scissors.textContent = "✂︎";
  scissors.setAttribute("aria-hidden", "true");
  host.append(scissors);
  const length = path.getTotalLength();
  const positions = [];
  for (let i = 0; i <= 64; i++) {
    const p = path.getPointAtLength((length * i) / 64),
      q = path.getPointAtLength(Math.min(length, (length * i) / 64 + 4));
    positions.push({
      opacity: 1,
      transform: `translate(${(p.x * frame.width) / svg.width}px,${(p.y * frame.height) / svg.height}px) rotate(${Math.atan2(q.y - p.y, q.x - p.x)}rad)`,
    });
  }
  scissors.animate(positions, { duration: 780, delay }).onfinish = () =>
    scissors.remove();
  const dx = a.left + a.width / 2 - b.left - b.width / 2,
    dy = a.top + a.height / 2 - b.top - b.height / 2;
  const zoom = Math.max(a.width, a.height) / Math.max(b.width, b.height);
  target.animate(
    [
      { transform: `translate(${dx}px,${dy}px) scale(${zoom})`, opacity: 0 },
      {
        offset: 0.55,
        transform: `translate(${dx}px,${dy}px) scale(${zoom})`,
        opacity: 0,
      },
      {
        offset: 0.65,
        transform: `translate(${dx}px,${dy - 9}px) scale(${zoom}) rotate(-6deg)`,
        opacity: 1,
      },
      { offset: 0.91, transform: "translateY(3px) rotate(4deg)" },
      { transform: "none" },
    ],
    { duration: 1240, delay, fill: "backwards" },
  );
}
