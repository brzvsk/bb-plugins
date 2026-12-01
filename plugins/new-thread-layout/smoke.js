// Live smoke check for Project Home, run in a headless bb browser-automation session:
//   S=$(bb browser-automation open --backend local --headless --machine <host> --json | jq -r .id)
//   bb browser-automation run "$S" --timeout 120s --script "$(cat smoke.js)"
//   bb browser-automation close "$S"
// Optional globals before the body: BASE (bb web origin), PROJECT_ID (a project with threads).
// Read-only: it clicks navigation only (Home, a project chip, the schedule button).
// Returns { ok, checks: [{ name, ok, detail }] }; each check names the bb hook it depends on.

const base = typeof BASE === "string" ? BASE : "http://127.0.0.1:38886";
const page = await browser.getPage("main");
const wait = ms => new Promise(r => setTimeout(r, ms));
const checks = [];
const check = (name, ok, detail = "") => checks.push({ name, ok: !!ok, detail: String(detail).slice(0, 200) });
const q = (sel) => page.evaluate(s => !!document.querySelector(s), sel);

await page.goto(base + "/", { waitUntil: "domcontentloaded" });
await wait(6000);

// Home: bb's personal project selected through the Home tab in the top bar.
check("place title and project links in the top bar (useComposeTopBar)", await q(".ph-topbar .ph-crumb-row .ph-projects .ph-place"));
await page.evaluate(() => [...document.querySelectorAll(".ph-topbar .ph-project-tab")].find(t => t.textContent.trim() === "Home")?.click());
await wait(3000);
const home = await page.evaluate(() => {
  const picker = document.querySelector('[data-testid="root-compose-compact-composer"] [data-promptbox-project-control]');
  return {
    board: !!document.querySelector("[data-ph-board]"),
    homeLabel: document.querySelector(".ph-topbar .ph-place")?.textContent?.trim() ?? "",
    picker: !!picker,
    chips: [...document.querySelectorAll(".ph-topbar .ph-project-tab")].map(c => c.textContent.trim()),
    groups: [...document.querySelectorAll(".ph-board .ph-group-title")].map(g => g.textContent.trim()).slice(0, 8),
    archivedLink: !!document.querySelector(".ph-archived-link"),
    scheduleCard: !!document.querySelector(".ph-schedule-card"),
  };
});
check("home board (homepageSection)", home.board);
check("title reads Home at home", home.homeLabel === "Home", home.homeLabel);
check("composer project picker found ([data-promptbox-project-control])", home.picker);
check("project links in the top bar", home.chips.length > 0 && !home.chips.includes("Home"), home.chips.join(" | "));
check("Archived link in Idle's heading (opens /settings/archived)", home.archivedLink);
check("schedule button left of Home", await q(".ph-crumb-row > .ph-schedule-button"));
// The schedule card may have been hidden by the author; show it through the button, then restore.
if (!home.scheduleCard) {
  await page.evaluate(() => document.querySelector(".ph-schedule-button")?.click());
  await wait(800);
}
// The card hides while bb's left sidebar is open (its ⌘\\ toggle's aria-expanded).
const sidebarOpen = await page.evaluate(() => [...document.querySelectorAll("button[aria-keyshortcuts]")].some(b => /^(Meta|Control)\+\\$/.test(b.getAttribute("aria-keyshortcuts") ?? "") && b.getAttribute("aria-expanded") === "true"));
check("schedule card on the left, hidden while the sidebar is open", sidebarOpen ? !(await q(".ph-schedule-card")) : await q(".ph-schedule-card .ph-schedule-panel"), sidebarOpen ? "sidebar open: hidden" : "shown");
if (!home.scheduleCard) await page.evaluate(() => document.querySelector(".ph-schedule-button")?.click());

// Into a project in place: the board stays mounted (no bb skeleton) and bb's own row returns.
const switched = await page.evaluate(async () => {
  const chip = [...document.querySelectorAll(".ph-topbar .ph-project-tab")].find(c => !c.hasAttribute("aria-current"));
  if (!chip) return { error: "no project chip" };
  const name = chip.textContent.trim();
  chip.click();
  let lostBoard = false;
  const t0 = performance.now();
  while (performance.now() - t0 < 1500) {
    if (!document.querySelector("[data-ph-board]")) lostBoard = true;
    await new Promise(r => setTimeout(r, 20));
  }
  const picker = document.querySelector('[data-testid="root-compose-compact-composer"] [data-promptbox-project-control]');
  return {
    name,
    lostBoard,
    crumb: document.querySelector(".ph-topbar .ph-place")?.textContent?.trim() ?? "",
    pickerShown: picker ? getComputedStyle(picker).display !== "none" : false,
    chips: document.querySelectorAll(".ph-topbar .ph-project-tab").length,
    rows: document.querySelectorAll("a.ph-row").length,
  };
});
check("project switch in place (composer.setSelection)", !switched.error && !switched.lostBoard, JSON.stringify(switched));
check("project title in top bar", !!switched.crumb && switched.crumb === switched.name, switched.crumb);
check("bb's own project row under the composer", switched.pickerShown && switched.chips > 1);

// A thread page: the overlay's header crumb (app-page-header-content-row) leads back without a skeleton.
const threadHref = await page.evaluate(() => document.querySelector("a.ph-row")?.getAttribute("href") ?? null);
if (threadHref) {
  await page.goto(base + threadHref, { waitUntil: "domcontentloaded" });
  await wait(6000);
  const header = await page.evaluate(() => {
    const row = document.querySelector('[data-testid="app-page-header-content-row"] .ph-crumb-row');
    return row ? row.textContent.replace(/\s+/g, " ").trim() : "";
  });
  check("thread header crumb (app-page-header-content-row)", header.startsWith("Home"), header);
  const back = await page.evaluate(async () => {
    document.querySelector('[data-testid="app-page-header-content-row"] a.ph-crumb-link')?.click();
    let skeleton = false;
    const t0 = performance.now();
    while (performance.now() - t0 < 2000) {
      if (document.querySelector("[class*=skeleton i], .animate-pulse")) skeleton = true;
      if (document.querySelector("[data-ph-board]")) break;
      await new Promise(r => setTimeout(r, 20));
    }
    return { board: !!document.querySelector("[data-ph-board]"), skeleton };
  });
  check("thread → project home without skeleton (navigate.toCompose)", back.board && !back.skeleton, JSON.stringify(back));
} else {
  check("thread header crumb (app-page-header-content-row)", false, "no thread row to open");
}

return { ok: checks.every(c => c.ok), checks };
