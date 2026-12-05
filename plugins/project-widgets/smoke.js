// Live smoke check for Project Widgets, run in a headless bb browser-automation session:
//   S=$(bb browser-automation open --backend local --headless --machine <host> --json | jq -r .id)
//   bb browser-automation run "$S" --timeout 120s --script "$(cat smoke.js)"
// Needs Project Home's sidebar (tiles), Cockpit's widgets (Бэкапы, Джобы, Звонки from cockpit scripts/bb_widgets.py) and none on BIBLE APP.
// Changes the pin preference and the right panel and puts both back. Returns { ok, checks }.

const base = typeof BASE === "string" ? BASE : "http://127.0.0.1:38886";
const page = await browser.getPage("main");
const wait = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (name, ok, detail = "") => checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 200) });
const state = () =>
  page.evaluate(() => {
    const r = el => (el ? el.getBoundingClientRect() : null);
    const card = document.querySelector(".pw-card");
    const toggle = document.querySelector(".pw-toggle");
    return {
      card: !!card,
      popover: !!card?.hasAttribute("data-pw-popover"),
      cardTop: r(card)?.top ?? null,
      cardRight: card ? window.innerWidth - r(card).right : null,
      toggle: toggle ? { label: toggle.getAttribute("aria-label"), pressed: toggle.getAttribute("aria-pressed"), left: r(toggle).left, top: r(toggle).top } : null,
      panelToggle: (() => { const b = document.querySelector('button[aria-label*="right panel"]'); return b ? { label: b.getAttribute("aria-label"), left: r(b).left } : null; })(),
      titles: [...document.querySelectorAll(".pw-widget .pw-title")].map(t => t.textContent),
      sectionTitle: [...document.querySelectorAll('[data-testid="plugin-homepage-sections"] h2')].some(h => h.textContent.includes("Project widgets") && h.offsetParent),
      aside: !!document.querySelector("[data-pw-aside]"),
    };
  });
const place = async name => {
  if (!(await page.evaluate(() => !!document.querySelector(".ph-sidebar")))) await page.evaluate(() => document.querySelector('button[aria-label^="Toggle sidebar"]')?.click());
  await wait(600);
  await page.evaluate(n => document.querySelector(`.ph-tile[aria-label="${n}"]`)?.click(), name);
  await wait(3000);
};

await page.setViewport({ width: 1700, height: 950 });
await page.goto(base + "/", { waitUntil: "domcontentloaded" });
await wait(5000);
const pinnedBefore = await page.evaluate(() => localStorage.getItem("project-widgets.pinned"));
await page.evaluate(() => localStorage.removeItem("project-widgets.pinned"));

await place("COCKPIT");
let s = await state();
check("wide pane: card shown, pinned by default", s.card && !s.popover && s.toggle?.pressed === "true", JSON.stringify(s.toggle));
check("card under the chrome row at the pane's right", s.cardTop >= 55 && s.cardTop <= 66 && s.cardRight <= 24, `${s.cardTop} ${s.cardRight}`);
check("button just left of bb's right-panel toggle", s.toggle && s.panelToggle && s.panelToggle.left - s.toggle.left > 20 && s.panelToggle.left - s.toggle.left < 40, `${s.toggle?.left} ${s.panelToggle?.left}`);
check("Cockpit widgets listed (the order is the author's)", [...s.titles].sort().join("|") === ["Бэкапы", "Джобы", "Звонки", "Security watch"].sort().join("|"), s.titles.join("|"));
check("no section title from bb", !s.sectionTitle);
check("button and card are no-drag in the desktop window row", await page.evaluate(() => [".pw-toggle", ".pw-card"].every(sel => { const st = getComputedStyle(document.querySelector(sel)); return (st.webkitAppRegion || st.getPropertyValue("app-region") || st.getPropertyValue("-webkit-app-region")) === "no-drag"; })));

// Refresh runs a widget's producer now: its time goes back to "now".
const ago = () => page.evaluate(() => [...document.querySelectorAll(".pw-widget")].find(w => w.querySelector(".pw-title")?.textContent.startsWith("Бэкапы"))?.querySelector(".pw-ago")?.textContent);

// Refresh: spins while the producer runs, then the widget is fresh.
await page.evaluate(() => document.querySelector('.pw-refresh[aria-label="Refresh Бэкапы"]')?.click());
await wait(80);
const spun = await page.evaluate(() => !!document.querySelector('.pw-refresh[data-pw-running]'));
await wait(4000);
check("Refresh runs the producer", (await ago()) === "now", `spinner seen: ${spun}`);
check("problem rows are actions, healthy rows are not", await page.evaluate(() => document.querySelectorAll("[data-pw-act]").length > 0 && [...document.querySelectorAll(".pw-row")].some(r => r.textContent.includes("в порядке") && !r.hasAttribute("data-pw-act"))));
check("every producer widget has Refresh", (await page.evaluate(() => document.querySelectorAll(".pw-refresh").length)) === 4);

// Pin off: the card hides and the choice stays.
await page.evaluate(() => document.querySelector(".pw-toggle")?.click());
await wait(300);
s = await state();
check("unpin hides the card", !s.card && s.toggle?.pressed === "false" && s.toggle?.label === "Pin project widgets");
check("pin choice stored", (await page.evaluate(() => localStorage.getItem("project-widgets.pinned"))) === "false");
await page.evaluate(() => document.querySelector(".pw-toggle")?.click());
await wait(300);
check("pin shows it again", (await state()).card);

// Right panel open: the pane is too narrow, the card hides and the button opens a popover.
await page.evaluate(() => document.querySelector('button[aria-label^="Show right panel"]')?.click());
await wait(1200);
s = await state();
check("narrow pane (right panel): card hidden, button stays", !s.card && s.toggle?.label === "Show project widgets", JSON.stringify(s.toggle));
await page.evaluate(() => document.querySelector(".pw-toggle")?.click());
await wait(300);
s = await state();
check("button opens the widgets as a popover", s.card && s.popover);
await page.keyboard.press("Escape");
await wait(300);
check("Escape closes the popover", !(await state()).card);
await page.evaluate(() => document.querySelector('button[aria-label^="Hide right panel"]')?.click());
await wait(1200);
check("panel closed: card back", (await state()).card);

// A project without widgets has neither card nor button.
await place("BIBLE APP");
s = await state();
check("no widgets (BIBLE APP): no card, no button", !s.card && !s.toggle);

await page.evaluate(v => (v === null ? localStorage.removeItem("project-widgets.pinned") : localStorage.setItem("project-widgets.pinned", v)), pinnedBefore);
return { ok: checks.every(c => c.ok), checks };
