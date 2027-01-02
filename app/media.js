"use strict";
const native = window.webkit?.messageHandlers?.guardApp;
const bridge = (kind, value = {}) => native.postMessage({ kind, ...value });
const $ = (id) => document.getElementById(id);
function disk() {
  if (native)
    return {
      read: async () => JSON.parse((await bridge("read")) || "null"),
      write: (s) =>
        bridge("write", { json: JSON.stringify(s), previous: s.revision - 1 }),
    };
  let db;
  return {
    read: () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("dontLoseIt-1", 1);
        open.onupgradeneeded = () => open.result.createObjectStore("journal");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          db = open.result;
          const get = db
            .transaction("journal")
            .objectStore("journal")
            .get("state");
          get.onsuccess = () => resolve(get.result);
          get.onerror = () => reject(get.error);
        };
      }),
    write: (s) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction("journal", "readwrite");
        const store = tx.objectStore("journal"),
          get = store.get("state");
        get.onsuccess = () => {
          if ((get.result?.revision || 0) !== s.revision - 1) {
            tx.abort();
            return;
          }
          store.put(s, "state");
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () =>
          reject(
            new Error("保存失败，请检查空间，或刷新以载入另一窗口的修改。"),
          );
      }),
  };
}
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d");
}
async function image(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
}
async function ingest(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await image(url);
    const scale = Math.min(1, 1440 / Math.max(img.width, img.height));
    const ctx = canvas(
      Math.round(img.width * scale),
      Math.round(img.height * scale),
    );
    ctx.drawImage(img, 0, 0, ctx.canvas.width, ctx.canvas.height);
    return ctx.canvas.toDataURL("image/jpeg", 0.87);
  } finally {
    URL.revokeObjectURL(url);
  }
}
function bounds(img, p, ratio) {
  const half = (Math.min(img.naturalWidth, img.naturalHeight) * ratio) / 2;
  const x = p.x * img.naturalWidth,
    y = p.y * img.naturalHeight;
  const l = Math.max(0, x - half),
    t = Math.max(0, y - half);
  return [
    l,
    t,
    Math.min(img.naturalWidth, x + half) - l,
    Math.min(img.naturalHeight, y + half) - t,
  ];
}
function crop(img, p, ratio, size) {
  const b = bounds(img, p, ratio),
    scale = Math.min(1, size / Math.max(b[2], b[3]));
  const ctx = canvas(Math.ceil(b[2] * scale), Math.ceil(b[3] * scale));
  ctx.drawImage(img, ...b, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return ctx.canvas.toDataURL("image/jpeg", 0.88);
}
async function border(src) {
  const img = await image(src),
    scale = Math.min(1, 340 / Math.max(img.width, img.height));
  const w = Math.ceil(img.width * scale),
    h = Math.ceil(img.height * scale);
  const c = canvas(w + 20, h + 20);
  for (let i = 0; i < 32; i++) {
    c.drawImage(
      img,
      10 + 8 * Math.cos(i * 0.2),
      10 + 8 * Math.sin(i * 0.2),
      w,
      h,
    );
  }
  c.globalCompositeOperation = "source-in";
  c.fillStyle = "white";
  c.fillRect(0, 0, w + 20, h + 20);
  c.globalCompositeOperation = "source-over";
  c.drawImage(img, 10, 10, w, h);
  return c.canvas.toDataURL();
}
async function cut(src, p, focused = false) {
  const payload = { image: src.split(",")[1], point: [p.x, p.y] };
  const png = (bytes) => "data:image/png;base64," + bytes;
  if (native) return [png(await bridge("cut", { ...payload, focused }))];
  const result = await fetch("/segment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, alternatives: true }),
    signal: AbortSignal.timeout(45000),
  });
  if (!result.ok)
    throw new Error("本机未开启分割模型，请改用方框剪贴或手写标签。");
  const { sticker, alternatives = [] } = await result.json();
  return [sticker, ...alternatives].map(png);
}
async function poster(day, items) {
  // Draw the same local lettering on the share card. No DOM capture or scene photo.
  await document.fonts.ready;
  const columns = items.length < 5 ? 2 : 3;
  const rows = Math.ceil(items.length / columns);
  const h = Math.max(910, 405 + rows * 324);
  const ctx = canvas(900, h);
  ctx.fillStyle = "#fbf8ed";
  ctx.fillRect(0, 0, 900, h);
  ctx.fillStyle = "#96947024";
  for (let y = 0; y < h; y += 34) ctx.fillRect(0, y, 900, 1);
  for (let x = 0; x < 900; x += 34) ctx.fillRect(x, 0, 1, h);
  const ink = "#362b23";
  const write = (text, x, y, font, color = ink, width = 900) => {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.fillText(text, x, y, width);
  };
  const date = new Date(day + "T12:00:00");
  ctx.textAlign = "center";
  for (let i = 0; i < 2; i++) {
    ctx.save();
    ctx.translate(111 + i * 93, 125);
    ctx.rotate(i ? 0.06 : -0.055);
    ctx.fillStyle = i ? "#ba8339" : "#bf543d";
    ctx.fillRect(-44, -59, 88, 118);
    write(day[8 + i], 0, 38, "600 116px Pen", "#fffaf0");
    ctx.restore();
  }
  ctx.textAlign = "left";
  write(
    date.toLocaleDateString("en-US", { month: "long", year: "numeric" }),
    277,
    115,
    "500 48px Pen",
  );
  write(
    date.toLocaleDateString("en-US", { weekday: "long" }),
    277,
    169,
    "42px Pen",
    "#a43e2b",
  );
  ctx.fillStyle = "#efc55273";
  ctx.fillRect(597, 146, 235, 24);
  write("一样不落", 609, 159, "53px Ink,serif");
  ctx.fillStyle = "#8f745c88";
  ctx.fillRect(68, 239, 764, 2);
  ctx.textAlign = "center";
  const span = 810 / columns;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const row = Math.floor(i / columns);
    const count = Math.min(items.length - row * columns, columns);
    const y = 240 + ((row + 0.5) * (h - 368)) / rows;
    ctx.save();
    ctx.translate(
      450 + span * ((i % columns) - (count - 1) / 2),
      y + (i % 2 ? 8 : -8),
    );
    ctx.rotate(i % 2 ? 0.066 : -0.065);
    ctx.shadowColor = "#5c3a2840";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 5;
    if (item.sticker) {
      const im = await image(item.sticker);
      const k = Math.min(
        (span - 50) / im.width,
        (rows === 1 ? 276 : 211) / im.height,
      );
      ctx.drawImage(
        im,
        (-im.width * k) / 2,
        (-im.height * k) / 2 - 22,
        im.width * k,
        im.height * k,
      );
      ctx.shadowColor = "transparent";
      write(
        item.name,
        0,
        rows === 1 ? 172 : 126,
        "34px Ink,serif",
        ink,
        span - 24,
      );
    } else {
      ctx.fillStyle = i % 2 ? "#e2e7ca" : "#f0dfad";
      ctx.fillRect(-span * 0.41, -82, span * 0.82, 164);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = "#91a27388";
      ctx.fillRect(-53, -98, 106, 35);
      for (let x = -53; x < 50; x += 18) ctx.fillRect(x, -98, 8, 35);
      const chars = [...item.name];
      const lines = Math.ceil(chars.length / (columns === 2 ? 10 : 7));
      const per = Math.ceil(chars.length / lines);
      for (let n = 0; n < lines; n++)
        write(
          chars.slice(n * per, (n + 1) * per).join(""),
          0,
          12 + 35 * (n - (lines - 1) / 2),
          "34px Ink,serif",
          ink,
          span * 0.74,
        );
    }
    ctx.restore();
  }
  write("Don’t Lose It", 450, h - 50, "600 50px Pen");
  return ctx.canvas.toDataURL();
}
