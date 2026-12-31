"use strict";
const Guard = (() => {
  const empty = () => ({
    schema: 1,
    revision: 0,
    current: null,
    draft: [],
    items: [],
    history: [],
    bags: [],
  });
  const shareModel = (card, selected) =>
    card.items
      .filter((x) => selected.includes(x.id))
      .map(({ name, sticker }) => ({ name, sticker }));
  function requireRule(ok, message) {
    if (!ok) throw new Error(message);
  }
  function followUp(g, now, moving) {
    if (
      !g.auto ||
      g.phase !== "waiting" ||
      !moving ||
      g.followed ||
      now - g.notice < 120000 ||
      now - g.notice > 180000 ||
      !g.items.some((x) => x.important && x.status === "pending")
    )
      return false;
    g.followed = true;
    return true;
  }
  function move(g, e, now) {
    if (
      (e.id != null && e.id !== g.id) ||
      (e.epoch != null && e.epoch !== g.epoch)
    )
      return;
    const paused = ["paused", "prompted"].includes(g.phase),
      waiting = g.phase === "waiting";
    function enter(phase, effect) {
      g.phase = phase;
      g.epoch++;
      g.changed = now;
      return effect;
    }
    switch (e.kind) {
      case "depart":
        if (g.auto && g.phase === "guarding") {
          g.notice = now;
          g.followed = false;
          return enter("waiting", "first");
        }
        break;
      case "pause":
      case "extend":
        if (
          (e.kind === "pause" && (waiting || g.phase === "guarding")) ||
          (e.kind === "extend" && paused)
        ) {
          requireRule([10, 30, 60].includes(e.minutes), "请选择暂离时间");
          g.until = now + 60000 * e.minutes;
          return enter(
            "paused",
            paused ? "replace" : waiting ? "cancel-arm" : "arm",
          );
        }
        break;
      case "due-unknown":
      case "due-far":
        if (g.phase === "paused" && now >= g.until) {
          g.phase = "prompted";
          return "neutral";
        }
        break;
      case "return":
      case "manual-return":
        if (paused) {
          delete g.until;
          return enter("guarding", "cancel");
        }
        break;
      case "check":
        if (paused || waiting || g.phase === "guarding") {
          delete g.until;
          delete g.point;
          return enter("checking", paused || waiting ? "cancel-open" : "open");
        }
        break;
    }
  }
  function apply(s, e, now = Date.now()) {
    const g = s.current,
      target = g ? g.items : s.draft;
    const item = target.find((x) => x.id === e.id);
    const active = () =>
      requireRule(!g || g.phase === "guarding", "请先返回守护页");
    const unique = () =>
      requireRule(!target.some((x) => x.id === e.item.id), "清单已包含该物品");
    function remember(x) {
      let owned = s.items.find((y) => y.id === x.id);
      if (!owned) {
        owned = { id: x.id, variants: [] };
        s.items.push(owned);
      }
      Object.assign(owned, { name: x.name, important: x.important });
      if (x.sticker && !owned.variants.includes(x.sticker))
        owned.variants.push(x.sticker);
      if (!owned.sticker) owned.sticker = x.sticker;
    }
    function close(returned) {
      for (const x of g.items) {
        delete x.source;
        delete x.point;
        if (x.status !== "missing") delete x.crop;
      }
      delete g.point;
      s.history.unshift({
        ...g,
        auto: false,
        phase: "completed",
        returned,
        ended: now,
      });
      s.current = null;
    }
    switch (e.kind) {
      case "add": {
        active();
        unique();
        const x = { ...e.item, name: e.item.name.trim(), status: "pending" };
        requireRule(x.name && x.id, "请输入物品名");
        target.push(x);
        if (g) remember(x);
        break;
      }
      case "reuse": {
        const old = s.items.find((x) => x.id === e.id);
        requireRule(old, "找不到物品");
        const { name, id, important, sticker } = old;
        return apply(
          s,
          { kind: "add", item: { name, id, important, sticker } },
          now,
        );
      }
      case "rename":
      case "important":
      case "remove":
        requireRule(!g && item, "只允许修改草稿");
        if (e.kind === "remove") target.splice(target.indexOf(item), 1);
        if (e.kind === "important") item.important = !item.important;
        if (e.kind === "rename") {
          requireRule(e.name.trim(), "请输入名称");
          item.name = e.name.trim();
        }
        break;
      case "discard":
        s.draft = [];
        break;
      case "start":
        requireRule(
          !g && s.draft.length && e.id && !s.history.some((x) => x.id === e.id),
          "请检查当前守护与清单",
        );
        s.draft.forEach(remember);
        s.current = {
          id: e.id,
          auto: !!e.auto,
          phase: "guarding",
          epoch: 0,
          items: s.draft,
          start: now,
          changed: now,
          day: e.day,
          place: e.place || "",
          point: e.point,
        };
        s.draft = [];
        break;
      case "pack":
      case "bulk":
      case "missing":
        requireRule(
          g && ["checking", "searching"].includes(g.phase),
          "请先开始核对",
        );
        if (e.kind === "bulk") {
          for (const x of target)
            if (!x.important && x.status === "pending") x.status = "packed";
        } else {
          requireRule(item && item.status !== "packed", "已核对或物品不存在");
          item.status = e.kind === "missing" ? "missing" : "packed";
        }
        if (target.every((x) => x.status === "packed")) close(true);
        else
          g.phase = target.some((x) => x.status === "missing")
            ? "searching"
            : "checking";
        break;
      case "close":
        requireRule(
          g?.phase === "searching" &&
            target.every((x) => x.status !== "pending"),
          "请先处理所有未核对项",
        );
        close(false);
        break;
      case "found": {
        const x = s.history
          .find((x) => x.id === e.session)
          ?.items.find((x) => x.id === e.id);
        requireRule(x?.status === "missing", "未找到该记录");
        if (!x.found) {
          x.found = now;
          delete x.crop;
          return "found";
        }
        break;
      }
      case "bag":
        requireRule(
          e.name.trim() &&
            e.ids.length &&
            e.ids.every((id) => s.items.some((x) => x.id === id)),
          "请填写包名并选择物品",
        );
        s.bags.push({ id: e.id, name: e.name.trim(), ids: e.ids });
        break;
      case "deleteBag":
        s.bags = s.bags.filter((x) => x.id !== e.id);
        break;
      case "main": {
        const old = s.items.find((x) => x.id === e.id);
        requireRule(old?.variants[e.index], "贴纸不存在");
        old.sticker = old.variants[e.index];
        break;
      }
      case "deleteHistory":
        s.history = s.history.filter((x) => x.id !== e.id);
        break;
      case "manual":
        if (g) {
          g.auto = false;
          delete g.point;
        }
        break;
      default:
        if (g) return move(g, e, now);
    }
  }
  return { empty, apply, move, followUp, shareModel };
})();
if (typeof module !== "undefined") module.exports = Guard;
