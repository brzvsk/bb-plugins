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
check("heading over the composer (compact home's first child)", await q('[data-testid="root-compose-compact-home"] > .ph-heading-holder .ph-heading-title'));
// Home through the heading's place menu (the right column hides when the screen is narrow).
await page.evaluate(() => document.querySelector(".ph-heading-switch")?.click());
await wait(300);
await page.evaluate(() => [...document.querySelectorAll(".ph-heading .ph-more-item")].find(a => a.textContent.trim() === "Home")?.click());
// Already at home the menu has no Home and stays open: close it.
await page.keyboard.press("Escape");
await wait(3000);
const home = await page.evaluate(async () => {
  const picker = document.querySelector('[data-testid="root-compose-compact-composer"] [data-promptbox-project-control]');
  return {
    board: !!document.querySelector("[data-ph-board]"),
    homeLabel: document.querySelector(".ph-heading-switch")?.textContent?.trim() ?? "",
    picker: !!picker,
    chips: await (async () => {
      document.querySelector(".ph-heading-switch")?.click();
      await new Promise(r => setTimeout(r, 300));
      const items = [...document.querySelectorAll(".ph-heading .ph-more-item")].map(c => c.textContent.trim());
      document.querySelector(".ph-heading-switch")?.click();
      return items;
    })(),
    status: document.querySelector(".ph-heading-status")?.textContent?.trim() ?? "",
    groups: [...document.querySelectorAll(".ph-board .ph-group-title")].map(g => g.textContent.trim()).slice(0, 8),
    archivedLink: !!document.querySelector(".ph-archived-link"),
    scheduleCard: !!document.querySelector(".ph-schedule-card"),
  };
});
check("home board (homepageSection)", home.board);
check("heading reads Home at home", home.homeLabel === "Home", home.homeLabel);
check("composer project picker found ([data-promptbox-project-control])", home.picker);
check("heading menu lists the other places", home.chips.length > 0 && !home.chips.includes("Home"), home.chips.join(" | "));
check("status line under the heading", !!home.status, home.status);
check("Archived link in Idle's heading (opens /settings/archived)", home.archivedLink);
// Open bb's left sidebar (its ⌘\\ toggle) to see the list.
await page.evaluate(() => { const b = [...document.querySelectorAll("button[aria-keyshortcuts]")].find(b => /^(Meta|Control)\+\\$/.test(b.getAttribute("aria-keyshortcuts") ?? "")); if (b && b.getAttribute("aria-expanded") !== "true") b.click(); });
await wait(800);
// The sidebar's list (experimental_threadList): place tiles and the schedule; Home's composer keeps its project picker.
const side = await page.evaluate(() => ({
  tiles: [...document.querySelectorAll(".ph-sidebar .ph-tile")].map(t => t.getAttribute("aria-label")),
  schedule: !!document.querySelector(".ph-sidebar .ph-schedule-panel"),
  picker: getComputedStyle(document.querySelector('[data-testid="root-compose-compact-composer"] [data-promptbox-project-control]') ?? document.body).display !== "none",
}));
check("sidebar list: place tiles, Home first (experimental_threadList)", side.tiles[0] === "Home" && side.tiles.length > 1, side.tiles.join(" | "));
check("sidebar list: the schedule under the tiles", side.schedule);
check("project picker shown under Home's composer", side.picker);

// Into a project in place: the board stays mounted (no bb skeleton) and bb's own row returns.
const switched = await page.evaluate(async () => {
  document.querySelector(".ph-heading-switch")?.click();
  await new Promise(r => setTimeout(r, 300));
  const chip = document.querySelector(".ph-heading .ph-more-item");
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
    crumb: document.querySelector(".ph-heading-switch")?.textContent?.trim() ?? "",
    pickerShown: picker ? getComputedStyle(picker).display !== "none" : false,
    chips: document.querySelectorAll(".ph-heading-switch").length,
    pickerHidden: picker ? getComputedStyle(picker).display === "none" : true,
    rows: document.querySelectorAll("a.ph-row").length,
  };
});
check("project switch in place (composer.setSelection)", !switched.error && !switched.lostBoard, JSON.stringify(switched));
check("project name as the heading", !!switched.crumb && switched.crumb.replace(/\s/g, "") === switched.name.replace(/\s/g, ""), switched.crumb);
check("bb's project picker hidden under the composer (the heading names the project)", switched.pickerHidden && switched.chips === 1);

// A thread page: the overlay's header crumb (app-page-header-content-row) leads back without a skeleton.
// A thread row on the board (schedule lines in the sidebar can lead to an automation instead).
const threadHref = await page.evaluate(() => document.querySelector("[data-ph-board] a.ph-row[href*=\"/threads/\"]")?.getAttribute("href") ?? null);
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
