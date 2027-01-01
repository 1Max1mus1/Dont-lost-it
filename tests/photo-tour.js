// Disposable simulator only. Past pages are fixtures. Today's three stickers
// are all cut from the selected image and verified against the live tray.
async function photoTour(file, speed = 1, checkpoint = async () => {}) {
  const wait = (ms) =>
    new Promise((resolve) => setTimeout(resolve, ms * speed));
  const find = async (selector) => {
    for (let i = 0; i < 240; i++) {
      const el = document.querySelector(selector);
      if (el && !el.disabled && el.getBoundingClientRect().width > 0) return el;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error(
      "Missing " + selector + " " + document.body.innerText.slice(-160),
    );
  };
  const tap = async (selector, pause = 1100) => {
    const el = await find(selector);
    const bounds = el.getBoundingClientRect();
    const bottom = el.closest("dialog")
      ? innerHeight - 15
      : Math.min(
          innerHeight - 15,
          document.querySelector("nav").getBoundingClientRect().top,
        );
    if (bounds.bottom > bottom || bounds.top < 0) {
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      await wait(550);
    }
    const r = el.getBoundingClientRect();
    const spot = document.createElement("i");
    const x = r.left + r.width / 2,
      y = r.top + r.height * (selector.includes('piece="1"') ? 0.74 : 0.5);
    spot.style.cssText =
      "position:fixed;width:34px;height:34px;border-radius:50%;border:2px solid white;background:#d7643a66;box-shadow:0 1px 6px #46251055;z-index:999;pointer-events:none;left:" +
      (x - 17) +
      "px;top:" +
      (y - 17) +
      "px";
    (document.querySelector("dialog[open]") || document.body).append(spot);
    spot.animate(
      [
        { transform: "scale(1.4)", opacity: 0 },
        { transform: "scale(.82)", opacity: 1, offset: 0.5 },
        { transform: "scale(1.15)", opacity: 0 },
      ],
      { duration: 480 * speed },
    );
    await wait(245);
    el.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      }),
    );
    await wait(250);
    spot.remove();
    await wait(pause);
  };
  await find('[data-a="photo"]');
  await document.fonts.ready;
  const handwriting = await document.fonts.load(
    "18px Ink",
    "今天带了什么手账回顾",
  );
  if (
    !handwriting.length ||
    handwriting.some((face) => face.status !== "loaded")
  )
    throw Error("Handwritten font missing");
  await checkpoint("handwriting");
  await wait(1400);
  // Simulate the picker returning an image. All subsequent UI actions use app controls.
  const pick = document.getElementById("pick"),
    dt = new DataTransfer();
  dt.items.add(file);
  pick.addEventListener("click", (e) => e.preventDefault(), { once: true });
  await tap('[data-a="photo"]', 150);
  pick.files = dt.files;
  pick.dispatchEvent(new Event("change", { bubbles: true }));
  const method = (await find(".clipping")).dataset.method;
  await wait(1550);
  await checkpoint("outlines");
  const paths = document.querySelectorAll("[data-piece]");
  if (paths.length !== 3)
    throw Error("Expected 3 objects, got " + paths.length);
  for (let i = 0; i < 3; i++) await tap('[data-piece="' + i + '"]', 1670);
  // Validate actual pixels, not just the number of items in the journal.
  const images = Array.from(document.querySelectorAll("#tray img"));
  const sample = async (index, x, y) => {
    const img = images[index];
    await img.decode();
    const c = document.createElement("canvas");
    c.width = 100;
    c.height = 100;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, 100, 100);
    return ctx.getImageData(x, y, 1, 1).data;
  };
  const [r, g, b, a] = await sample(2, 24, 56);
  if (a < 200 || r - b < 35) throw Error("Card portrait missing from cutout");
  if ((await sample(1, 50, 34))[3] > 40) throw Error("Headphone opening lost");
  await checkpoint("pieces");
  const cutouts = images.map((img) => img.src);
  await tap("#review", 1350);
  for (const i of [0, 1]) {
    const link = await find(`.proof .line:nth-child(${i + 1}) select`);
    link.value = "demo-" + i;
    link.dispatchEvent(new Event("change", { bubbles: true }));
    await wait(670);
  }
  await tap(".proof .line:last-child .star", 1050);
  await checkpoint("review");
  await tap("#paste", 1360);
  const place = await find("#place");
  for (const c of "图书馆 · 窗边") {
    place.value += c;
    place.dispatchEvent(new Event("input", { bubbles: true }));
    await wait(145);
  }
  await wait(600);
  await tap('[data-a="start"]', 2300);
  await checkpoint("guard");
  await tap('[data-a="check"]', 1400);
  await checkpoint("checklist");
  await tap('[data-a="bulk"]', 1100);
  await tap('[data-a="pack"]', 1400);
  await find("article.card .stamp");
  const shown = Array.from(
    document.querySelectorAll("article.entry .piece img"),
  );
  if (shown.length !== 3 || shown.some((img, i) => img.src !== cutouts[i]))
    throw Error("Page differs from cutouts");
  const current = document.querySelector(".leaf").getAttribute("aria-label");
  const result = document.querySelector("article.card").innerText;
  await checkpoint("page");
  await wait(4050);
  await tap('#tools [data-a="cover"]', 2150);
  await checkpoint("cover");
  await tap(".open-book", 1450);
  await tap('.folio [data-a="turn"]:first-child', 2350);
  await find("article.entry + article.entry");
  const earlier = document.querySelector(".leaf").getAttribute("aria-label");
  if (earlier === current) throw Error("Page did not turn");
  await checkpoint("previous");
  await tap('.folio [data-a="turn"]:last-child', 1650);
  if (document.querySelector(".leaf").getAttribute("aria-label") !== current)
    throw Error("Wrong return date");
  await checkpoint("today");
  await tap(".week-tab", 1300);
  const week = await find(".week-insert");
  if (
    week.querySelectorAll(".specimens .piece").length < 3 ||
    !week.querySelector('[aria-current="date"]:enabled')
  )
    throw Error("Incomplete weekly insert");
  await checkpoint("week");
  await wait(4150);
  return (
    method +
    " " +
    current +
    " " +
    result +
    " | " +
    earlier +
    " | " +
    week.innerText
  );
}
