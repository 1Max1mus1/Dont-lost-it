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
function paperShape(group, w) {
  const { width: W, height: H, left, top, pixels } = group,
    m = canvas(W, H);
  const px = m.createImageData(W, H);
  for (const i of pixels)
    px.data[4 * ((Math.floor(i / w) - top) * W + (i % w) - left) + 3] = 255;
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
      for (const k of [x ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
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
async function findPieces(im, src, library) {
  const scale = Math.min(1, 850 / Math.max(im.width, im.height));
  let w = Math.round(im.width * scale),
    h = Math.round(im.height * scale);
  const c = canvas(w, h);
  c.drawImage(im, 0, 0, w, h);
  const desk = deskLabels(c.getImageData(0, 0, w, h).data, w, h);
  let groups = regions(desk.labels, w, h),
    method = "desk";
  // On a cluttered background prefer the device's instance labels.
  if (native && (desk.noisy || groups.length < 2 || groups.length > 6)) {
    try {
      const grid = await bridge("instances", { image: src.split(",")[1] });
      const vision = regions(
        Uint8Array.from(atob(grid.data), (v) => v.charCodeAt(0)),
        grid.width,
        grid.height,
      );
      if (vision.length) {
        groups = vision;
        w = grid.width;
        h = grid.height;
        method = "vision";
      }
    } catch {}
  }
  const known = [];
  for (const item of library.filter((x) => x.sticker).slice(-36)) {
    try {
      known.push({ item, features: await signature(item.sticker) });
    } catch {}
  }
  const pieces = [];
  for (const g of groups) {
    const { path, mask } = paperShape(g, w);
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
      closest(v, examples, 0.29)?.name ||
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
async function cutPage(src, request) {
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
  const { pieces, w, h, method } = await findPieces(im, src, library);
  if (!live()) return;
  if (!pieces.length) {
    popup(
      "换个位置试试",
      "<p>没有看清轮廓。把物品分开摆放，或手动点选。</p>" +
        fallback +
        sub("photo", "重选照片") +
        btn("add", "手写添加"),
    );
    $("hand").onclick = manual;
    return;
  }
  const chosen = () => pieces.filter((p) => p.picked);
  function draw() {
    popup(
      "剪下随身物品",
      `<section class="clipping" data-method="${method}">
    <p>点一下剪下，再点一下放回。</p>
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
    $("review").onclick = review;
    $("hand").onclick = manual;
    redraw();
  }
  function review() {
    const selected = chosen();
    popup(
      "今天带了这些",
      `<p>共 ${selected.length} 件 · 点名字修改，重要物品点星标。</p>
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
