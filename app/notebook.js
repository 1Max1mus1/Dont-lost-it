"use strict";
// A page is a projection of completed sessions. Dates and stamps come from
// the original session, even after midnight or a later recovery.
const Notebook = (() => {
  function bind(history) {
    const byDate = new Map();
    for (const session of history) {
      if (!byDate.has(session.day)) byDate.set(session.day, []);
      byDate.get(session.day).push(session);
    }
    const pages = Array.from(byDate.keys())
      .sort()
      .map((key, i) => {
        const sessions = byDate.get(key).sort((a, b) => a.start - b.start);
        const items = sessions.flatMap((s) => s.items);
        return {
          key,
          number: i + 1,
          sessions,
          count: new Set(items.map((x) => x.id)).size,
          missing: items.filter((x) => x.status === "missing" && !x.found)
            .length,
          stamps: sessions.filter((x) => x.returned).length,
        };
      });
    return {
      pages,
      find: (key) => pages.find((p) => p.key === key),
      before: (key) => pages.findLast((p) => p.key < key),
      after: (key) => pages.find((p) => p.key > key),
    };
  }

  // Work with calendar dates, so daylight-saving transitions cannot shorten a week.
  function recap(book, key) {
    const monday = new Date(key + "T00:00:00Z");
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const dates = Array.from({ length: 7 }, (_, i) =>
      new Date(monday.getTime() + i * 86400000).toISOString().slice(0, 10),
    );
    const days = dates.map(book.find).filter(Boolean);
    const visits = new Map();
    for (const p of days) {
      for (const session of p.sessions) {
        for (const { id, name, sticker } of session.items) {
          const old = visits.get(id);
          visits.set(id, {
            id,
            name,
            sticker: sticker || old?.sticker,
            last: p.key,
            days: (old?.days || 0) + (old?.last === p.key ? 0 : 1),
          });
        }
      }
    }
    return {
      dates,
      days: days.length,
      items: [...visits.values()].sort((a, b) => b.days - a.days),
      outings: days.reduce((n, p) => n + p.sessions.length, 0),
      stamps: days.reduce((n, p) => n + p.stamps, 0),
    };
  }
  const trail = `<svg class="ink-trail" viewBox="0 0 90 46" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65">
    <path d="M3 35c12-15 32-23 37-14s-14 12-11-1c2-9 22-16 44-7m-8-9 10 10-13 4"/>
    <path d="M76 31q3 7 9 6-7 1-7 7-1-6-7-6 6-1 5-7" fill="#ebc577"/>
  </svg>`;
  const paw = `<svg viewBox="0 0 44 40" class="paw" aria-hidden="true" fill="currentColor">
    <ellipse cx="7" cy="18" rx="4.3" ry="6.4" transform="rotate(-27 7 18)"/>
    <ellipse cx="16" cy="9" rx="4.5" ry="6.6" transform="rotate(-13 16 9)"/>
    <ellipse cx="28" cy="8" rx="4.5" ry="6.6" transform="rotate(16 28 8)"/>
    <ellipse cx="37" cy="17" rx="4" ry="6.1" transform="rotate(24 37 17)"/>
    <path d="M22 17c-5 0-7 6-10 8-8 6-3 15 6 11 7-3 10 3 15-1 6-6-5-17-11-18"/>
  </svg>`;
  const glint = `<svg aria-hidden="true" viewBox="0 0 41 39" class="glint" fill="#ecb951" stroke="#7a5230" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.6">
      <path d="M22 4Q23 16 32 17 23 18 21 29 20 19 12 18 21 16 22 4Z"/>
      <path d="M8 22Q9 29 15 30 9 31 8 37 7 31 2 30 7 29 8 22Z"/>
      <path d="m7 8 4 4M15 2l1 5m13 1 4-5" fill="none"/>
    </svg>`;
  function spread(book, key) {
    const { dates, days, items, outings, stamps } = recap(book, key);
    const closing =
      outings > 0 && stamps === outings
        ? "一样不落"
        : `收集了 ${stamps} 枚印章`;
    const crossesYear = dates[0].slice(0, 4) !== dates[6].slice(0, 4);
    return `<section class="week-insert">
      <div class="period">${printed(dates[0])} — ${printed(dates[6]).slice(crossesYear ? 0 : 5)}</div>
      <div class="week-strip">${dates
        .map((date, i) => {
          const logged = book.find(date);
          return `<button data-a="date" data-id="${date}" aria-label="${date}${logged ? " 打开手账" : " 没有记录"}" ${logged ? "" : "disabled"} ${date === key ? 'aria-current="date"' : ""}><small>${"一二三四五六日"[i]}</small><b>${date.slice(-2)}</b></button>`;
        })
        .join("")}</div>
      <div class="week-line">记了 ${days} 天，带过 ${items.length} 件物品。</div>
      <div class="specimens">${glint}${items.map((x) => `<div class="piece">${x.sticker ? thumb(x) + `<small>${esc(x.name)}</small>` : `<span class="memo">${esc(x.name)}</span>`}<span class="frequency">${x.days} 天</span></div>`).join("")}</div>
      <div class="postscript">${paw}<span>这周出门 ${outings} 次，${closing}</span></div>
    </section>`;
  }
  const printed = (key) => key.replaceAll("-", ".");
  const week = (key) =>
    new Date(key + "T12:00:00").toLocaleDateString("zh-CN", {
      weekday: "short",
    });
  function cover(book) {
    const { pages } = book,
      first = pages[0],
      last = pages.at(-1);
    const range = first
      ? printed(first.key) + (first !== last ? "  —  " + printed(last.key) : "")
      : "";
    return `<section class="binding">
    <button data-a="${last ? "date" : "home"}" data-id="${last?.key || ""}" class="cloth" aria-label="${last ? "翻开手账" : "记下第一天"}">
      <span class="bookplate">
        <strong>一样不落</strong>
        <span class="pen-title">Don’t Lose It</span>
        <img src="nap.png" alt="">
        <span class="inscription">${range || "从今天开始记"}</span>
      </span>
      <span class="cover-count"><span>已记 ${pages.length} 天 · 守护 ${pages.reduce((n, p) => n + p.sessions.length, 0)} 次</span><span>收集了 ${pages.reduce((n, p) => n + p.stamps, 0)} 枚印章</span></span>
      <span class="open-book">${last ? "翻开手账" : "记下第一天"}　→</span>
    </button>
    <div class="between">${btn("home", "回到今天")}${btn("calendar", icon("date") + " 按日期查找")}</div>
    </section>`;
  }

  function contents(book, key) {
    const months = new Map();
    for (const p of [...book.pages].reverse()) {
      const month = p.key.slice(0, 7);
      if (!months.has(month)) months.set(month, []);
      months.get(month).push(p);
    }
    const focus = months.has(key.slice(0, 7))
      ? key.slice(0, 7)
      : months.keys().next().value;
    return `<div class="contents">
      <div class="lookup"><input type="date" id="date" aria-label="选择日期" value="${key}">${btn("date", "查看当天", "secondary")}</div>
      ${book.pages.length ? `<div class="between"><small>共 ${book.pages.length} 页</small>${btn("cover", "看封面")}</div>` : "<p>完成核对后，当天的记录会收在这里。</p>"}
      ${Array.from(
        months,
        ([month, days]) => `<details ${focus === month ? "open" : ""}>
        <summary>${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月　<small>${days.length} 天 · ${days.reduce((n, p) => n + p.stamps, 0)} 枚印章</small></summary>
        ${days
          .map(
            (
              p,
            ) => `<button data-a="date" data-id="${p.key}" ${key === p.key ? 'aria-current="page"' : ""}>
          <span>${p.key.slice(-2)} 日　${week(p.key)}</span><small>${p.sessions.length} 次 · ${p.count} 件${p.missing ? " · 还在找" : ""}</small>
          <i>${String(p.number).padStart(2, "0")}</i></button>`,
          )
          .join("")}
      </details>`,
      ).join("")}
    </div>`;
  }

  function entry(h) {
    const lost = h.items.filter((x) => x.status === "missing");
    const stamp = h.returned
      ? "一样不落"
      : lost.some((x) => !x.found)
        ? "还在找"
        : "找到啦！";
    const end =
      day(h.ended) === h.day
        ? ""
        : day(h.ended).slice(5).replace("-", "/") + " ";
    return `<article class="card entry">
      <div class="scraps">
        <div class="ticket">
          <span class="hand-time">${time(h.start)} – ${end}${time(h.ended)}</span>
          ${h.place ? `<div class="place">${esc(h.place)}</div>` : ""}
          <button class="edit-entry" data-a="entryMenu" data-id="${esc(h.id)}" aria-label="管理 ${time(h.start)} 的记录">···</button>
        </div>
        ${pile(h.items)}
        <span class="stamp ${h.returned ? "" : "recovery"}">${stamp}</span>
        ${h.items.length <= 3 ? trail : ""}${h.items[0]?.sticker ? glint : ""}
      </div>
      ${lost.map((x) => (x.found ? `<p>${esc(x.name)} · ${day(x.found)} 找到了</p>` : sub("past", "寻找 " + esc(x.name), h.id + ":" + x.id))).join("")}
    </article>`;
  }
  function turnControl(target, back) {
    return `<button data-a="turn" ${target ? 'data-id="' + target.key + '"' : "disabled"}>${back ? "‹　上一页" : "下一页　›"}</button>`;
  }
  function leaf(book, key, pending) {
    const p = book.find(key),
      prev = book.before(key),
      next = book.after(key);
    const [y, m, d] = key.split("-");
    const month = new Date(key + "T12:00:00").toLocaleDateString("en-US", {
      month: "long",
    });
    return `<section class="leaf" aria-label="${key} 的手账">
      <div class="leaf-heading">
        <button class="page-date" data-a="calendar" aria-label="${key}，选择日期">
        <strong>${d}<svg aria-hidden="true" viewBox="0 0 90 77"><path d="M74 12C37 -5 -3 25 5 52S68 81 83 39C94 9 58 -1 27 14"/></svg></strong><span>${month} ${y}<small>${week(key)}${key === day() ? "　·　今天" : ""}</small></span>
        </button>
        ${p ? `<button class="week-tab" data-a="week" aria-label="查看这周的手账">${sketch("berry")}这周</button>` : sketch("berry")}
      </div>
      ${
        p
          ? `<div class="day-caption"><span>守护 ${p.sessions.length} 次　随身 ${p.count} 件</span><small class="${p.missing ? "red" : ""}">${p.missing ? "还在找 " + p.missing + " 件" : "印章 " + p.stamps + " 枚"}</small></div>${p.sessions.map(entry).join("")}`
          : '<div class="empty-leaf">' +
            sketch("pencil") +
            "<p>这一天还没有手账。</p></div>"
      }
      ${p?.sessions.length === 1 && p.count <= 3 && !pending.length && !p.missing ? `<div class="cat-tail" aria-hidden="true">${paw}${paw}<img src="nap.png" alt=""></div>` : ""}
      ${pending.length ? `<aside class="older-missing" aria-label="往日还在找的物品">${pending.map((x) => btn("past", "还在找 · " + esc(x.name) + "　" + x.day.slice(5).replace("-", "/"), "", x.session + ":" + x.id)).join("")}</aside>` : ""}
      <div class="folio">
        ${turnControl(prev, true)}
        <button data-a="calendar" aria-label="手账目录">${p ? "第 " + p.number + " / " + book.pages.length + " 页" : "目录"}</button>
        ${turnControl(next, false)}
      </div>
    </section>`;
  }
  return { bind, cover, contents, leaf, recap, spread };
})();
if (typeof module !== "undefined") module.exports = Notebook;
