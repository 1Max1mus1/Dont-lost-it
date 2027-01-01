// Only for a brand-new recording simulator. Leave today and the draft empty.
const { empty, apply } = require("../app/core.js");
const { readFileSync } = require("node:fs");
const path = require("node:path");
function pastPages(today = new Date()) {
  const state = empty();
  const previous = [
    ["笔记本", "notebook"],
    ["耳机", "headphones"],
    ["水杯"],
    ["围巾"],
  ].map(([name, file], i) => ({
    name,
    id: "demo-" + i,
    important: false,
    sticker: file
      ? "data:image/png;base64," +
        readFileSync(
          path.join(__dirname, "fixtures/stickers", file + ".png"),
          "base64",
        )
      : undefined,
  }));
  function visit(offset, hour, place, ids) {
    const when = new Date(today);
    when.setDate(when.getDate() - offset);
    when.setHours(hour, 15, 0, 0);
    const key = new Date(+when - when.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
    for (const i of ids)
      apply(state, { kind: "add", item: previous[i] }, +when);
    apply(
      state,
      { kind: "start", id: "prior-" + state.history.length, day: key, place },
      +when,
    );
    when.setMinutes(when.getMinutes() + 98);
    apply(state, { kind: "check" }, +when);
    apply(state, { kind: "bulk" }, +when);
  }
  visit(2, 10, "旧书店", [0, 3, 1]);
  visit(1, 9, "自习室", [1, 0, 2]);
  visit(1, 14, "街角咖啡馆", [0, 3, 1]);
  state.revision = 1;
  return state;
}
module.exports = { pastPages };
if (require.main === module) process.stdout.write(JSON.stringify(pastPages()));
