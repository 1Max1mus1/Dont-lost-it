"use strict";
const db = disk(),
  page = $("page"),
  sheet = $("sheet");
const uid = () =>
    crypto.randomUUID?.() ||
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join(""),
  day = (t = Date.now()) =>
    new Date(t - new Date(t).getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
const time = (t) =>
  new Date(t).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
const esc = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const btn = (a, label, cls = "", id = "") =>
  `<button type="button" data-a="${a}" data-id="${id}" class="${cls}">${label}</button>`;
const main = (a, t, id) => btn(a, t, "primary full", id),
  sub = (a, t, id) => btn(a, t, "secondary full", id);
const icon = (k) =>
  `<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linejoin="round" stroke-linecap="round"><path d="${
    {
      date: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M8 14h2m4 0h2m-8 3h2",
      book: "M6 3h14v18H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M9 3v18m4-14h4",
      bag: "M4 8h16l1 13H3ZM8 10V7a4 4 0 0 1 8 0v3",
      camera: "M3 7h4l2-3h6l2 3h4v13H3ZM16 13a4 4 0 1 1-8 0a4 4 0 0 1 8 0",
      settings:
        "M3 6h4m4 0h10M3 12h10m4 0h4M3 18h5m4 0h9M7 4h4v4H7zM13 10h4v4h-4zM8 16h4v4H8z",
    }[k]
  }"/></svg>`;
const thumb = (x) =>
  x.sticker
    ? `<img class="item" alt="" src="${x.sticker}">`
    : `<span class="label" aria-hidden="true">${esc([...x.name][0])}</span>`;
const pile = (items) =>
  `<div class="pile">${items.map((x) => `<div class="piece">${x.sticker ? thumb(x) + "<small>" + esc(x.name) + "</small>" : '<span class="memo">' + esc(x.name) + "</span>"}</div>`).join("")}</div>`;
let state,
  tab = "home",
  selected = day(),
  saving = false,
  photo,
  point,
  sticker,
  ratio = 0.32,
  token = 0,
  toastTimer,
  localGrid = false,
  available = false;
const list = () => state.current?.items || state.draft;
function popup(title, content) {
  sheet.innerHTML = `<div class="between"><h2>${title}</h2>${btn("exit", "关闭")}</div><div class="error" role="alert"></div>${content}`;
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
function toast(msg) {
  clearTimeout(toastTimer);
  $("toast").textContent = msg;
  $("toast").className = "show";
  toastTimer = setTimeout(() => ($("toast").className = ""), 3500);
}
function error(e) {
  if (sheet.open)
    sheet.querySelector(".error").textContent = e.message || String(e);
  else toast(e.message || String(e));
}
function exit() {
  sheet.close();
  sheet.replaceChildren();
  token++;
  photo = sticker = point = null;
}
sheet.oncancel = exit;
async function save(...events) {
  if (saving) throw Error("正在保存，请稍候");
  saving = true;
  try {
    const old = state.current,
      next = structuredClone(state);
    let feedback;
    for (const e of events) feedback = Guard.apply(next, e) || feedback;
    next.revision++;
    await db.write(next);
    state = next;
    if (old && !next.current) {
      tab = "reading";
      selected = old.day;
    }
    if (tab === "draft" && !next.draft.length) tab = "home";
    if (
      events[0].kind === "deleteHistory" &&
      !next.history.some((h) => h.day === selected)
    ) {
      const book = Notebook.bind(next.history);
      selected = (book.before(selected) || book.after(selected))?.key || day();
      tab = book.pages.length ? "reading" : "home";
    }
    exit();
    render();
    if (old && !next.current && events[0].kind !== "discard") {
      const latest = Array.from(page.querySelectorAll(".edit-entry"))
        .find((el) => el.dataset.id === old.id)
        ?.closest("article");
      if (next.history[0].returned)
        latest?.querySelector(".stamp")?.classList.add("just-stamped");
      const rect = latest?.getBoundingClientRect();
      if (rect && (rect.top < 0 || rect.bottom > innerHeight - 70))
        latest.scrollIntoView({
          block: rect.height > innerHeight - 70 ? "start" : "center",
        });
      toast(
        next.history[0].returned ? "都带齐啦！" : "还在找的物品，已记在手账里",
      );
    }
    if (feedback === "found")
      popup(
        "手账已更新",
        `<div class="center feedback">${thumb(next.history.find((g) => g.id === events[0].session).items.find((x) => x.id === events[0].id))}<p><span class="stamp">找到啦！</span></p>${day()} · 记在手账里了</div>`,
      );
    if (native) await syncDevice();
  } finally {
    saving = false;
  }
}
function addButtons() {
  return (
    main("photo", icon("camera") + " 拍照或选择照片") +
    sub("add", "＋ 手写名称标签") +
    (state.items.length ? sub("reuse", "从物品栏或包包添加") : "")
  );
}
function editor() {
  return (
    `<div class="between"><h2>清单确认 · ${list().length}</h2>${btn("discard", "丢弃草稿", "red")}</div><p>草稿已保存在本机。尚未开启守护。</p>` +
    list()
      .map(
        (x) =>
          `<div class="line">${thumb(x)}<div class="grow">${btn("rename", esc(x.name) + " ✎", "", x.id)}</div>${btn("important", x.important ? "★ 重要" : "☆ 普通", x.important ? "red" : "", x.id)}${btn("remove", "移除", "", x.id)}</div>`,
      )
      .join("") +
    "<hr><p>还有没拍到的东西吗？</p>" +
    sub("more", "＋ 添加物品") +
    main("begin", "确认清单，开始守护")
  );
}
function active(g) {
  const paused = ["paused", "prompted"].includes(g.phase),
    checking = ["searching", "checking"].includes(g.phase);
  const left = g.items.filter((x) => x.status === "pending").length;
  let body = `<div class="between"><span class="kicker">${time(g.start)} 开始</span><small>${g.auto ? "自动提醒 · 试用" : "手动核对"}</small></div><hr>`;
  if (!checking)
    return (
      body +
      `<h1>${paused ? "已暂离" : g.phase === "waiting" ? "准备离开了吗？" : "正在守护"} · ${g.items.length} 件</h1>` +
      (paused
        ? `<p>${g.until <= Date.now() ? "暂离时间到了。可延长暂离或开始核对。" : "暂离至 " + time(g.until)} 离场提醒仍暂停，物品请妥善保管。</p>`
        : g.auto
          ? "<p>离场判断可能延迟或缺失，离开前请主动核对。</p>"
          : "<p>离开前请主动核对，当前不会自动提醒。</p>") +
      pile(g.items) +
      (paused
        ? main("manual-return", "我回来了") + sub("away", "延长暂离")
        : sub("away", "只是暂离")) +
      main("check", "准备离开，开始核对") +
      (g.phase === "guarding" ? sub("more", "＋ 补充物品") : "")
    );
  return (
    body +
    `<h1>离场核对</h1><p>待核对 ${left} / ${g.items.length} 件　★ 重要物品逐件确认</p>` +
    (g.items.some((x) => !x.important && x.status === "pending")
      ? sub("bulk", "确认其余普通物品已带走")
      : "") +
    g.items
      .map(
        (
          x,
        ) => `<div class="line checklist-item">${thumb(x)}<div class="grow"><strong>${x.important ? "★ " : ""}${esc(x.name)}</strong>
 ${x.status === "packed" ? '<b class="green">✓ 已带走</b>' : x.status === "missing" ? btn("evidence", "还在找 · 看记录", "red", x.id) + btn("pack", "找到了", "secondary", x.id) : btn("pack", "已带走", "secondary", x.id) + btn("missing", "还没找到", "red", x.id)}</div></div>`,
      )
      .join("") +
    (g.phase === "searching"
      ? left
        ? "<p>结束前请先处理其余物品。</p>"
        : main("close", "暂时找不到，结束本次核对")
      : "")
  );
}
const sketch = (kind) =>
  `<i aria-hidden="true" class="sketch ${kind}"><img src="sketches.png" alt=""></i>`;
let lastDiary;
function diary() {
  const [y, m, d] = selected.split("-");
  const date = new Date(selected + "T12:00:00");
  const month = date.toLocaleDateString("en-US", { month: "long" });
  const weekday = date.toLocaleDateString("en-US", { weekday: "long" });
  const first = new Date(selected.slice(0, 8) + "01T12:00:00");
  const offset = (first.getDay() + 6) % 7;
  const end = new Date(first);
  end.setMonth(first.getMonth() + 1, 0);
  const last = end.getDate();
  const dates = new Set(state.history.map((h) => h.day));
  let cells =
    [..."MTWTFSS"].map((x) => `<b>${x}</b>`).join("") +
    "<span></span>".repeat(offset);
  for (let i = 1; i <= last; i++) {
    const key = `${y}-${m}-${String(i).padStart(2, "0")}`;
    cells += `<button type="button" data-a="date" data-id="${key}" aria-label="${key}${dates.has(key) ? " 有手账" : ""}" class="${dates.has(key) ? "logged" : ""}" ${selected === key ? 'aria-pressed="true"' : ""}>${i}</button>`;
  }
  return `<div class="almanac">
    <div class="dateline"><button data-a="calendar" class="tear" aria-label="${selected}，选择日期">
      <span class="tiles"><b>${d[0]}</b><b>${d[1]}</b></span>
      <span class="month">${month} ${y}<em>${weekday}</em></span>
    </button>
    ${day() === selected ? sketch("berry") : btn("home", "回到今天", "back")}</div>
    <div class="month-grid">${cells}</div>
  </div>
  <figure><img src="nap.png" alt="趴在笔记本上睡着的小橘猫，身边摆着一杯茶和铅笔">
    <span aria-hidden="true">z Z z</span>
    <figcaption>记得带我回家呀
    <svg viewBox="0 0 80 48" aria-hidden="true"><path d="M3 42Q63 52 64 5M53 17L64 4L73 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></figcaption>
  </figure>`;
}
function introduction(compact) {
  if (compact)
    return `<section class="quick" aria-label="再记一份清单">
    <button data-a="photo" aria-label="拍照或选择照片">${sketch("camera")}拍照</button>
    <button data-a="reuse" aria-label="从已有物品开始">${sketch("pack")}已有物品</button>
    <button data-a="add" aria-label="手写添加">${sketch("pencil")}手写添加</button>
  </section>`;
  return `<section class="start"><h1>今天带了什么？</h1>
    <p>拍下桌上的物品，离开前一件件核对。</p>
    <div class="choices">
      ${btn("photo", sketch("camera") + "<span>拍照或选择照片</span>", "capture")}
      ${btn("reuse", sketch("pack") + "<span>从已有物品开始</span>")}
      ${btn("add", sketch("pencil") + "<span>手写添加</span>")}
    </div></section>`;
}
function home(book, reading) {
  const today = selected === day(),
    g = state.current;
  const pending = state.history.flatMap((h) =>
    reading && h.day === selected
      ? []
      : h.items
          .filter((x) => x.status === "missing" && !x.found)
          .map((x) => ({ name: x.name, id: x.id, session: h.id, day: h.day })),
  );
  let content = "";
  if (reading) {
    content = Notebook.leaf(book, selected, today ? pending : []);
    if (!today || g || state.draft.length)
      content += btn(
        state.draft.length && !g ? "draft" : "home",
        g ? "返回当前守护" : state.draft.length ? "继续今天的记录" : "回到今天",
        "return-day full",
      );
    else content += introduction(true);
  } else if (g) content = '<div class="card">' + active(g) + "</div>";
  else if (state.draft.length)
    content =
      tab === "draft"
        ? editor()
        : `<div class="card"><h2>未完成的草稿</h2>${pile(state.draft)}<p>尚未守护</p>${main("draft", "继续整理")}${btn("discard", "丢弃草稿", "red")}</div>`;
  else content = introduction(pending.length);
  if (!reading && today && pending.length)
    content +=
      "<hr><h2>还在找</h2>" +
      pending
        .map((x) =>
          sub("past", esc(x.name) + " · " + x.day, x.session + ":" + x.id),
        )
        .join("");
  if (!reading && book.pages.length && !g && tab !== "draft")
    content += btn(
      "cover",
      icon("book") + " 翻开手账本　·　已记 " + book.pages.length + " 天",
      "open-archive full",
    );
  return content;
}
function library() {
  return (
    `<h1>物品栏</h1><p>${state.items.length} 件物品 · ${state.items.reduce((a, x) => a + x.variants.length, 0)} 张贴纸</p>` +
    (state.items.length
      ? sub("bag", "＋ 创建包包模板") +
        state.bags
          .map(
            (b) =>
              `<div class="line"><b class="grow">${esc(b.name)} · ${b.ids.length} 件</b>${btn("reuse", "选用", "secondary", b.id)}${btn("deleteBag", "删除", "red", b.id)}</div>`,
          )
          .join("") +
        "<hr>" +
        state.items
          .map(
            (x) =>
              `<div class="line">${thumb(x)}<div class="grow"><strong>${esc(x.name)}</strong><small>${x.variants.length ? x.variants.length + " 张贴纸" : "手写标签"}</small></div>${btn("detail", "查看", "secondary", x.id)}</div>`,
          )
          .join("")
      : '<div class="note">' +
        sketch("pack") +
        "<p>开始守护后，清单里的物品会留在这里。</p>" +
        main("home", "回到手账") +
        "</div>")
  );
}
function render() {
  if (!state) return;
  const book = Notebook.bind(state.history);
  const reading =
    tab === "reading" ||
    (tab === "home" &&
      !state.current &&
      !state.draft.length &&
      !!book.find(selected));
  const cover = tab === "cover";
  $("book").classList.toggle("reading", reading);
  $("book").classList.toggle("closed", cover);
  const tools = $("tools");
  tools.innerHTML =
    (!cover && book.pages.length
      ? btn("cover", icon("book") + (reading ? " 封面" : ""))
      : "") +
    btn("calendar", icon("date") + (reading ? " 目录" : "")) +
    (reading && book.find(selected)
      ? btn("share", "分享本日", "share-day")
      : "") +
    btn("settings", icon("settings"));
  tools
    .querySelector("[data-a=calendar]")
    .setAttribute("aria-label", "查看日历");
  tools.querySelector("[data-a=settings]").setAttribute("aria-label", "设置");
  tools
    .querySelector("[data-a=cover]")
    ?.setAttribute("aria-label", "手账本封面");
  $("book").classList.toggle(
    "opening",
    tab === "home" &&
      !state.current &&
      !state.draft.length &&
      selected === day() &&
      !state.history.some(
        (h) =>
          h.day === selected ||
          h.items.some((x) => x.status === "missing" && !x.found),
      ),
  );
  const days = JSON.stringify([
    selected,
    day(),
    ...state.history.map((x) => x.day),
  ]);
  if (days !== lastDiary) {
    $("diary").innerHTML = diary();
    lastDiary = days;
  }
  page.innerHTML = cover
    ? Notebook.cover(book)
    : tab === "library"
      ? library()
      : home(book, reading);
  document.querySelector("nav").innerHTML =
    btn("home", icon("book") + "手账", tab !== "library" ? "on" : "") +
    btn("library", icon("bag") + "物品栏", tab === "library" ? "on" : "");
}
function checklist(items) {
  return items
    .map(
      (x) =>
        `<label class="line"><input type="checkbox" value="${x.id}">${thumb(x)}<span>${esc(x.name)}</span></label>`,
    )
    .join("");
}
const chosen = () =>
  Array.from(sheet.querySelectorAll(":checked"), (x) => x.value);
function addForm(choices = []) {
  const withPhoto = choices.length > 0;
  sticker = choices[0];
  const opts = state.items.filter((x) => !list().some((y) => x.id === y.id));
  popup(
    "确认物品",
    `${withPhoto ? '<img class="preview" src="' + sticker + '" alt="贴纸">' : ""}
 ${choices.length > 1 ? '<div class="outlines" role="group" aria-label="选一个完整的轮廓"></div>' : ""}
 ${opts.length ? '<label>物品身份<select id="match"><option value="">创建新物品</option>' + opts.map((x) => '<option value="' + x.id + '">' + esc(x.name) + "</option>").join("") + "</select></label>" : ""}
 <label>物品名称<input id="name" maxlength="25" placeholder="例如 降噪耳机"></label><label class="row"><input type="checkbox" id="important">重要，离开时逐件确认</label>` +
      main("confirm", "加入清单") +
      (withPhoto ? sub("recut", "重新剪贴") : ""),
  );
  if (choices.length > 1) {
    const group = sheet.querySelector(".outlines");
    group.textContent = "选完整的物品";
    choices.forEach((src, index) => {
      const option = document.createElement("button");
      option.setAttribute("aria-label", "轮廓 " + (index + 1));
      option.setAttribute("aria-pressed", String(index === 0));
      const img = new Image();
      img.src = src;
      img.alt = "";
      option.append(img);
      option.onclick = () => {
        group
          .querySelector('[aria-pressed="true"]')
          .setAttribute("aria-pressed", "false");
        option.setAttribute("aria-pressed", "true");
        sticker = src;
        sheet.querySelector(".preview").src = src;
      };
      group.append(option);
    });
  }
  if ($("match"))
    $("match").onchange = (e) => {
      const x = opts.find((y) => y.id === e.target.value);
      $("name").value = x?.name || "";
      $("important").checked = !!x?.important;
    };
  if (!withPhoto) $("name").focus();
}
function capture() {
  popup(
    "点选物品",
    `<p>点物品主体，避开花纹和文字。手动剪贴时可调整方框。${native ? "智能剪贴使用设备上的 Vision。" : available ? "智能剪贴使用本机 SAM 2。" : "可用方框直接剪贴。"}</p>
 <div class="scene"><img id="source" alt="本次照片" src="${photo}"><div class="reticle"></div></div>
 <label>方框大小<input id="size" type="range" min="10" max="80" value="${Math.round(ratio * 100)}"></label>` +
      (available ? main("ai", "智能剪贴") : "") +
      sub("box", "按方框剪贴") +
      btn("add", "改用手写标签") +
      btn("photo", "重选照片"),
  );
  const img = $("source"),
    box = sheet.querySelector(".reticle");
  function update() {
    if (!point) return;

    box.style.cssText =
      "display:block;left:" +
      point.x * 100 +
      "%;top:" +
      point.y * 100 +
      "%;width:" +
      ratio * Math.min(img.width, img.height) +
      "px;height:" +
      ratio * Math.min(img.width, img.height) +
      "px";
  }
  img.onclick = (e) => {
    const r = img.getBoundingClientRect();
    point = {
      x: (e.clientX - r.left) / r.width,
      y: (e.clientY - r.top) / r.height,
    };
    update();
  };
  img.onload = update;
  $("size").oninput = (e) => {
    ratio = +e.target.value / 100;
    update();
  };
}
function evidence(h, x) {
  const source = x.source
    ? `<div class="scene"><img alt="本次照片" src="${x.source}"><div class="reticle" style="display:block;width:12%;aspect-ratio:1;border-radius:50%;left:${100 * x.point.x}%;top:${100 * x.point.y}%"></div></div>`
    : x.crop
      ? `<img class="preview" alt="局部证据" src="${x.crop}">`
      : "<p>本次没有现场照片。</p>";
  popup(
    "最近出现",
    thumb(x) +
      `<h3>${esc(x.name)} · ${h.day} ${time(x.taken || h.start)}</h3><p>${esc(h.place || "未填写地点")} · ${h.point ? "本次有守护点" : "无定位记录"}</p>${source}<p>记录仅供回忆，无法确定物品现在的位置。</p>` +
      (h === state.current
        ? main("pack", "找到了", x.id) + sub("exit", "继续核对")
        : main("found", "确认找到了", h.id + ":" + x.id)),
  );
}
let sharing = [],
  shareURL;
function toList() {
  tab = state.current ? "home" : "draft";
  selected = day();
}
async function action(a, id) {
  const g = state.current;
  const act = (kind = a) => save({ kind, id: id || undefined });
  const confirm = (title, body, operation) =>
    popup(
      title,
      "<p>" + body + "</p>" + main(operation, "确认", id) + sub("exit", "取消"),
    );
  switch (a) {
    case "exit":
      exit();
      break;
    case "home":
    case "draft":
    case "library":
      exit();
      tab = a;
      selected = day();
      render();
      window.scrollTo(0, 0);
      break;
    case "cover":
      exit();
      tab = "cover";
      render();
      window.scrollTo(0, 0);
      break;
    case "calendar":
      popup(
        "手账目录",
        Notebook.contents(Notebook.bind(state.history), selected),
      );
      break;
    case "week":
      popup("这一周", Notebook.spread(Notebook.bind(state.history), selected));
      break;
    case "entryMenu": {
      const h = state.history.find((x) => x.id === id);
      if (h)
        popup(
          "这次守护",
          `<p>${h.day}　${time(h.start)} – ${time(h.ended)}</p>` +
            btn("deleteHistory", "删除记录", "red full", h.id),
        );
      break;
    }
    case "turn":
    case "date": {
      const key = id || $("date")?.value || day();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw Error("请选择有效日期。");
      const opening = tab === "cover";
      const direction = key < selected ? "backward" : "forward";
      const book = Notebook.bind(state.history);
      selected = key;
      tab = key === day() && !book.find(key) ? "home" : "reading";
      exit();
      render();
      window.scrollTo(0, 0);
      if (a === "turn" || opening)
        page
          .querySelector(".leaf")
          ?.classList.add(opening ? "forward" : direction);
      break;
    }
    case "settings":
      popup(
        "设置与隐私",
        "<p>数据只保存在本机。清除浏览器数据或卸载应用可能导致记录丢失。结束核对后只保留贴纸。如果还有物品没找到，也会保留对应的局部照片，确认找到后自动清除。</p><p>自动离场提醒为 iPhone 试用能力，不能替代手动检查。</p>" +
          (g?.auto ? sub("manual", "关闭本次自动提醒") : "") +
          btn("reset", "清空本机手账和物品", "red full"),
      );
      break;
    case "reset":
      confirm(
        "清空全部数据？",
        "所有贴纸、历史和当前守护都将删除，无法撤销。",
        "erase",
      );
      break;
    case "erase": {
      const reset = Guard.empty();
      reset.revision = state.revision + 1;
      await db.write(reset);
      state = reset;
      exit();
      tab = "home";
      selected = day();
      render();
      if (native) await syncDevice();
      break;
    }
    case "discard":
      confirm("丢弃草稿？", "未确认的清单与照片将清除。", "discardNow");
      break;
    case "discardNow":
      await act("discard");
      break;
    case "deleteHistory":
      confirm(
        "删除本次记录？",
        "这次的记录和局部照片都会删除，包括还在找的物品记录。物品栏不变。",
        "deleteNow",
      );
      break;
    case "deleteNow":
      await act("deleteHistory");
      break;
    case "more":
      popup("添加物品", addButtons());
      break;
    case "photo":
      $("pick").value = "";
      $("pick").click();
      break;
    case "add":
      sticker = photo = point = null;
      addForm();
      break;
    case "confirm": {
      const item = {
        id: $("match")?.value || uid(),
        name: $("name").value.trim(),
        important: $("important").checked,
      };
      const match = state.items.find((x) => x.id === item.id);
      if (sticker)
        Object.assign(item, {
          source: photo,
          point,
          sticker,
          taken: Date.now(),
          crop: crop(
            await image(photo),
            point,
            Math.min(0.85, ratio * 1.4),
            500,
          ),
        });
      else if (match) item.sticker = match.sticker;
      const other = photo;
      toList();
      await save({ kind: "add", item });
      if (other)
        popup(
          "已剪下 " + esc(item.name),
          pile([item]) +
            main("again", "继续剪这张照片") +
            sub("exit", "查看清单"),
        );
      if (other) photo = other;
      break;
    }
    case "again":
      point = null;
      capture();
      break;
    case "recut":
      capture();
      break;
    case "ai":
    case "box": {
      if (!point) throw Error("先点照片里要剪下的物品。");
      const request = ++token,
        original = photo,
        center = point;
      const raw = crop($("source"), center, ratio, 380);
      popup("剪贴中…", "<p>正在处理本次照片。</p>" + sub("recut", "返回调整"));
      try {
        const masks = a === "box" ? [raw] : await cut(original, center);
        const choices = await Promise.all(masks.map(border));
        if (token !== request || !sheet.open) return;
        addForm(choices);
      } catch (e) {
        if (token === request) {
          capture();
          error(e);
        }
      }
      break;
    }
    case "rename":
      popup(
        "修改名称",
        '<input id="name" maxlength="25" value="' +
          esc(list().find((x) => x.id === id).name) +
          '">' +
          main("renameNow", "保存", id),
      );
      break;
    case "renameNow":
      await save({ kind: "rename", id, name: $("name").value });
      break;
    case "reuse":
    case "bag": {
      if (a === "reuse" && g && g.phase !== "guarding")
        throw Error("请先返回守护或完成当前核对。");
      const bag = state.bags.find((x) => x.id === id);
      const items =
        a === "bag"
          ? state.items
          : state.items.filter(
              (x) =>
                (!bag || bag.ids.includes(x.id)) &&
                !list().some((y) => x.id === y.id),
            );
      popup(
        a === "bag" ? "新建包包" : bag ? esc(bag.name) : "选择今天携带的物品",
        (a === "bag"
          ? '<input id="name" maxlength="20" placeholder="包包名称">'
          : !bag
            ? state.bags
                .map((b) => sub("reuse", icon("bag") + " " + esc(b.name), b.id))
                .join("")
            : "") +
          (items.length
            ? btn("all", "全选") +
              checklist(items) +
              main(a === "bag" ? "saveBag" : "use", "确认选择")
            : "<p>没有可添加的物品。</p>" + sub("add", "手写添加")),
      );
      break;
    }
    case "all":
      sheet
        .querySelectorAll("[type=checkbox]")
        .forEach((x) => (x.checked = true));
      break;
    case "saveBag":
      await save({
        kind: "bag",
        id: uid(),
        name: $("name").value,
        ids: chosen(),
      });
      break;
    case "use":
      if (!chosen().length) throw Error("请选择物品");
      toList();
      await save(...chosen().map((id) => ({ kind: "reuse", id })));
      break;
    case "detail": {
      const x = state.items.find((x) => x.id === id);
      popup(
        esc(x.name),
        "<p>点贴纸设为主贴纸。历史记录不受影响。</p>" +
          x.variants
            .map((sticker, i) =>
              btn(
                "main",
                thumb({ sticker }) + (sticker === x.sticker ? " ✓" : ""),
                "secondary",
                id + ":" + i,
              ),
            )
            .join("") +
          "<hr><h3>最近记录</h3>" +
          state.history
            .filter((h) => h.items.some((i) => i.id === id))
            .slice(0, 4)
            .map((h) => sub("date", h.day + " · " + time(h.start), h.day))
            .join(""),
      );
      break;
    }
    case "main":
      await save({
        kind: "main",
        id: id.split(":")[0],
        index: +id.split(":")[1],
      });
      break;
    case "begin":
      popup(
        "开始前确认",
        `<p>本次共 ${list().length} 件，重要物品需要逐件核对。</p><label>地点备注（可选，仅本机）<input id="place" maxlength="28" placeholder="例如 二楼靠窗"></label>` +
          (native
            ? "<p>离场提醒需要定位和通知权限。只保留本次守护点，不记录路线。试用期间持续获取后台位置，结束或核对后停止。通知会显示部分物品名，可能延迟。</p>" +
              sub("automatic", "开启自动提醒")
            : "<p>电脑上请手动开始离场核对，关闭页面后不会自动提醒。</p>") +
          main("start", "先用手动核对"),
      );
      break;
    case "automatic":
    case "start": {
      const ident = uid(),
        place = $("place")?.value.trim() || "";
      let auto = false;
      if (a === "automatic" && native) {
        const ticket = ++token;
        popup(
          "正在获取守护点",
          "<p>请允许定位与通知。</p>" + sub("start", "改用手动核对"),
        );
        try {
          auto = await bridge("prepare", { id: ident });
        } catch {}
        if (ticket !== token || !sheet.open) return;
        if (!auto) {
          popup(
            "暂时无法自动提醒",
            "<p>未获得所需权限或准确位置。可在系统设置中检查后重试。</p>" +
              main("start", "手动核对"),
          );
          break;
        }
      }
      tab = "home";
      selected = day();
      await save({
        kind: "start",
        id: ident,
        auto,
        point: auto || null,
        place,
        day: selected,
      });
      break;
    }
    case "away":
      popup(
        "只是暂离",
        "<p>离场提醒将暂停。到期提示一次，未回应时保持暂停。</p>" +
          [10, 30, 60]
            .map((n) => sub("pause", n + " 分钟", String(n)))
            .join(""),
      );
      break;
    case "pause":
      await save({ kind: g.until ? "extend" : "pause", minutes: +id });
      break;
    case "missing":
      await act();
      evidence(
        state.current,
        list().find((x) => x.id === id),
      );
      break;
    case "evidence":
      evidence(
        g,
        list().find((x) => x.id === id),
      );
      break;
    case "past": {
      const h = state.history.find((x) => x.id === id.split(":")[0]);
      evidence(
        h,
        h.items.find((x) => x.id === id.split(":")[1]),
      );
      break;
    }
    case "found":
      await save({
        kind: "found",
        session: id.split(":")[0],
        id: id.split(":")[1],
      });
      break;
    case "close":
      confirm(
        "结束本次核对？",
        "没找到的物品会留在手账的「还在找」里，找到后可以回来标记。",
        "closeNow",
      );
      break;
    case "closeNow":
      await act("close");
      break;
    case "share": {
      sharing = [
        ...new Map(
          state.history
            .filter((h) => h.day === selected)
            .flatMap((h) => h.items)
            .map((x) => [x.id, x]),
        ).values(),
      ];
      popup(
        "选择分享内容",
        "<p>取消勾选可隐藏物品。不会显示地点、详细时间和重要标记。请检查名称与贴纸内容。</p>" +
          checklist(sharing) +
          main("preview", "预览分享卡"),
      );
      await action("all");
      break;
    }
    case "preview": {
      if (!chosen().length) throw Error("请至少保留一件物品");
      shareURL = await poster(
        selected,
        Guard.shareModel({ items: sharing }, chosen()),
      );
      popup(
        "分享预览",
        '<img class="preview" alt="分享卡预览" src="' +
          shareURL +
          '">' +
          main("export", native ? "确认分享" : "确认并保存 PNG") +
          sub("share", "重新选择"),
      );
      break;
    }
    case "export":
      if (native) await bridge("share", { image: shareURL.split(",")[1] });
      else {
        const link = document.createElement("a");
        link.href = shareURL;
        link.download = "一样不落-" + selected + ".png";
        link.click();
      }
      break;
    default:
      await act();
  }
}
document.addEventListener("click", (e) => {
  const el = e.target.closest("button[data-a]");
  if (state && el && !saving) {
    ++token;
    action(el.dataset.a, el.dataset.id).catch(error);
  }
});
$("pick").onchange = async (e) => {
  if (!e.target.files.length) return;
  try {
    const request = ++token;
    const src = await ingest(e.target.files[0]);
    if (request !== token) return;
    point = sticker = null;
    photo = src;
    try {
      await cutPage(src, request);
    } catch {
      if (request === token && sheet.open) capture();
    }
  } catch {
    error(Error("照片无法读取，请重试或手动添加。"));
  }
};
async function syncDevice() {
  const g = state.current;
  const success = await bridge(
    "sync",
    g
      ? {
          id: g.id,
          epoch: g.epoch,
          phase: g.phase,
          auto: g.auto,
          until: g.until || 0,
          important: g.items.some((x) => x.important),
          point: g.point || [],
          sample: g.items
            .slice(0, 2)
            .map((x) => x.name)
            .join("、"),
          count: g.items.length,
        }
      : {},
  );
  if (!success && g?.auto) {
    const manual = structuredClone(state);
    Guard.apply(manual, { kind: "manual" });
    manual.revision++;
    await db.write(manual);
    state = manual;
    render();
    toast("自动提醒不可用，已改为手动核对");
  }
}
window.deviceEvent = async (event) => {
  if (!state || saving) return false;
  const g = state.current;
  if (!g || g.id !== event.id || g.epoch !== event.epoch) return true;
  if (event.kind === "depart" && !g.auto) return true;
  if (event.kind === "choosePause") {
    if (g.phase === "waiting") {
      selected = day();
      tab = "home";
      render();
      await action("away");
    }
    return true;
  }
  if (["depart", "return", "check", "manual"].includes(event.kind)) {
    if (event.kind === "manual" && !g.auto) return true;
    await save(event);
    selected = day();
    tab = "home";
    render();
  }
  return true;
};
async function tick() {
  const g = state?.current;
  if (
    !sheet.open &&
    !saving &&
    g?.phase === "paused" &&
    g.until <= Date.now()
  ) {
    await save({ kind: "due-unknown", id: g.id, epoch: g.epoch });
    if (!native || !g.auto) toast("暂离时间到了，可延长或开始核对。");
  }
}
async function init() {
  state = (await db.read()) || Guard.empty();
  if (state.schema !== 1) throw Error("记录版本无法读取，请不要清空数据。");
  available = !!native;
  render();
  if (native) {
    await syncDevice();
    await bridge("ready");
  } else if (location.protocol === "http:") {
    try {
      const health = await (await fetch("/health")).json();
      available = health.status === "ok";
      localGrid = available && health.instances === true;
    } catch {}
  }
  await tick();
  setInterval(() => tick().catch(error), 10000);
}
let swipe;
page.addEventListener(
  "touchstart",
  (e) => {
    const leaf = e.target.closest(".leaf");
    const t = e.touches[0];
    swipe =
      leaf &&
      !sheet.open &&
      e.touches.length === 1 &&
      !e.target.closest("button,input,select")
        ? { leaf, x: t.clientX, y: t.clientY }
        : null;
  },
  { passive: true },
);
page.addEventListener("touchcancel", () => (swipe = null));
page.addEventListener(
  "touchend",
  (e) => {
    const origin = swipe;
    swipe = null;
    if (
      !origin ||
      !origin.leaf.isConnected ||
      saving ||
      sheet.open ||
      e.touches.length
    )
      return;
    const t = e.changedTouches[0],
      dx = t.clientX - origin.x,
      dy = t.clientY - origin.y;
    if (Math.abs(dx) < 58 || Math.abs(dx) < Math.abs(dy) * 1.8) return;
    const buttons = origin.leaf.querySelectorAll("[data-a=turn]");
    buttons[dx < 0 ? 1 : 0]?.click();
  },
  { passive: true },
);
init().catch((e) => {
  page.textContent = "手账载入失败：" + e.message;
});
