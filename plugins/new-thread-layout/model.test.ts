import { describe, expect, it } from "vitest";
import { buildBoard, buildOverview, cronRhythm, threadPlan, foldRepeats, ranRuns, residentThreadIds, spawnedBy, threadAutomations, threadLastRuns, cronOccurrences, cronSetTime, cronShiftDays, dayDelta, moveProject, scheduleDays, statusOf, type BoardThread } from "./model";
import { formatAgo, formatDay, formatRunDay, formatNextRun, formatNextRunShort, formatStamp, firstLine, readDraft } from "./format";
import { automationRunSeq, latestActivity } from "./previews";

const NOW = Date.parse("2026-10-30T12:00:00+03:00");
const H = 60 * 60 * 1000;

function thread(over: Partial<BoardThread> & { id: string }): BoardThread {
  return {
    projectId: "p1",
    href: `/projects/p1/threads/${over.id}`,
    displayTitle: over.id,
    parentThreadId: null,
    status: "idle",
    runtimeStatus: "idle",
    indicator: "none",
    hasPendingInteraction: false,
    isUnread: false,
    isPinned: false,
    isArchived: false,
    archivedAt: null,
    isHidden: false,
    updatedAt: NOW - H,
    ...over,
  };
}

describe("buildBoard", () => {
  it("splits a project's root threads into pinned, running and idle; archived ones stay out", () => {
    const threads = [
      thread({ id: "pin", isPinned: true }),
      thread({ id: "work", runtimeStatus: "active", status: "active", updatedAt: NOW - 5 * H }),
      thread({ id: "idle", updatedAt: NOW - H }),
      thread({ id: "child", parentThreadId: "idle" }),
      thread({ id: "done", isArchived: true, archivedAt: NOW - 3 * H }),
      thread({ id: "old", isArchived: true, archivedAt: NOW - 8 * 24 * H }),
      thread({ id: "other", projectId: "p2" }),
      thread({ id: "hidden", isHidden: true }),
    ];
    const b = buildBoard(threads, [], "p1", NOW);
    expect(b.pinned.map(r => r.thread.id)).toEqual(["pin"]);
    expect(b.running.map(r => r.thread.id)).toEqual(["work"]);
    expect(b.inProgress.map(r => r.thread.id)).toEqual(["idle"]);
    expect(b.inProgress[0].children).toBe(1);
    expect(b.scheduled).toEqual([]);
  });

  it("lists every upcoming automation under Scheduled; a recurring one's own thread shows only there unless pinned", () => {
    const threads = [
      thread({ id: "daily", updatedAt: NOW - H }),
      thread({ id: "loud", isUnread: true, runtimeStatus: "active" }),
      thread({ id: "manager", isPinned: true }),
      thread({ id: "later", updatedAt: NOW - H }),
      thread({ id: "watched" }),
      thread({ id: "ran", updatedAt: NOW - H }),
    ];
    const automations = [
      { id: "a1", projectId: "p1", name: "Daily", enabled: true, nextRunAt: NOW + 2 * H, execution: { targetThreadId: "daily" } },
      { id: "a2", projectId: "p1", name: "Loud", enabled: true, nextRunAt: NOW + 3 * H, execution: { targetThreadId: "loud" } },
      { id: "a3", projectId: "p1", name: "Manager", enabled: true, nextRunAt: NOW + 7 * H, execution: { targetThreadId: "manager" } },
      { id: "a4", projectId: "p1", name: "Fresh", enabled: true, nextRunAt: NOW + 4 * H },
      { id: "a5", projectId: "p1", name: "Paused", enabled: false, nextRunAt: NOW + 4 * H },
      // A one-off run into an existing thread: the thread waits under Scheduled until the run…
      { id: "a6", projectId: "p1", name: "Later", enabled: true, nextRunAt: NOW + 5 * H, execution: { targetThreadId: "later" }, trigger: { triggerType: "once" } },
      // …and once it has run, the thread is an ordinary thread again.
      { id: "a8", projectId: "p1", name: "Done once", enabled: false, nextRunAt: null, lastRunAt: NOW - H, execution: { targetThreadId: "ran" }, trigger: { triggerType: "once" } },
      // A script automation works through the thread it last ran in.
      { id: "a7", projectId: "p1", name: "Watch", enabled: true, nextRunAt: NOW + 6 * H, execution: { mode: "script" }, lastRunThreadId: "watched", trigger: { triggerType: "schedule" } },
    ];
    const b = buildBoard(threads, automations, "p1", NOW);
    // Even running or unread, a recurring automation's thread stays out of the lists.
    expect(b.running.map(r => r.thread.id)).toEqual([]);
    expect(b.inProgress.map(r => r.thread.id)).toEqual(["ran"]);
    // …but "All threads" has them, pinned ones aside.
    expect(b.resident.map(r => r.thread.id).sort()).toEqual(["daily", "later", "loud", "watched"]);
    expect(b.pinned[0].nextRunAt).toBe(NOW + 7 * H);
    expect(b.pinned[0].automationNames).toEqual(["Manager"]);
    // A line whose thread has news (unread, or at work) stays on top until read; pinned ones keep
    // their place by time.
    expect(b.scheduled.map(r => [r.automation.name, r.thread?.id ?? null])).toEqual([
      ["Loud", "loud"],
      ["Daily", "daily"],
      ["Fresh", null],
      ["Later", "later"],
      ["Watch", "watched"],
      ["Manager", "manager"],
      ["Paused", null],
    ]);
  });

  it("puts a snoozed thread away until its run, even though the author wrote there before", () => {
    const threads = [thread({ id: "later" })];
    const snooze = { id: "s", projectId: "p1", name: "later: snooze", enabled: true, nextRunAt: NOW + 20 * H, createdAt: NOW - 60_000, execution: { targetThreadId: "later" }, trigger: { triggerType: "once" } };
    const b = buildBoard(threads, [snooze], "p1", NOW, new Map([["later", NOW - H]]));
    expect(b.inProgress).toEqual([]);
    expect(b.scheduled.map(r => r.thread?.id)).toEqual(["later"]);
  });

  it("gives an automation's thread back to the lists when the author writes there after its last run", () => {
    const threads = [
      thread({ id: "mine", runtimeStatus: "active", isUnread: true }),
      thread({ id: "its", updatedAt: NOW - H }),
      thread({ id: "never-ran" }),
    ];
    const automations = [
      { id: "a1", projectId: "p1", name: "Taken", enabled: true, nextRunAt: NOW + H, lastRunAt: NOW - 3 * H, execution: { targetThreadId: "mine" } },
      { id: "a2", projectId: "p1", name: "Ran after", enabled: true, nextRunAt: NOW + 2 * H, lastRunAt: NOW - H, execution: { targetThreadId: "its" } },
      { id: "a3", projectId: "p1", name: "Fresh", enabled: true, nextRunAt: NOW + 3 * H, execution: { targetThreadId: "never-ran" } },
    ];
    const turns = new Map([
      ["mine", NOW - 2 * H],
      ["its", NOW - 2 * H],
      ["never-ran", NOW - 5 * H],
    ]);
    const b = buildBoard(threads, automations, "p1", NOW, turns);
    expect(b.running.map(r => r.thread.id)).toEqual(["mine"]);
    // "never-ran": written to 5 h ago and quiet since, so it is back in the schedule.
    expect(b.inProgress.map(r => r.thread.id)).toEqual([]);
    // Quiet and read, a taken thread stays for an hour after the author's message, then goes back.
    const quiet = buildBoard([thread({ id: "its" })], [automations[1]], "p1", NOW, new Map([["its", NOW - 10 * 60_000]]));
    expect(quiet.inProgress.map(r => [r.thread.id, r.returnsAt])).toEqual([["its", NOW + 50 * 60_000]]);
    // Its news shows in the lists; the schedule line stays quiet.
    expect(b.scheduled.map(r => [r.automation.name, !!r.news])).toEqual([
      ["Taken", false],
      ["Ran after", false],
      ["Fresh", false],
    ]);
  });

  it("separates running threads from idle ones, attention first, then recency", () => {
    const threads = [
      thread({ id: "recent", updatedAt: NOW }),
      thread({ id: "ask", hasPendingInteraction: true, updatedAt: NOW - 9 * H }),
      thread({ id: "busy", runtimeStatus: "active", updatedAt: NOW - 9 * H }),
    ];
    const b = buildBoard(threads, [], "p1", NOW);
    expect(b.running.map(r => r.thread.id)).toEqual(["busy"]);
    expect(b.inProgress.map(r => r.thread.id)).toEqual(["ask", "recent"]);
  });

  it("counts a root as running while any descendant or background work runs", () => {
    const threads = [
      thread({ id: "lead" }),
      thread({ id: "child", parentThreadId: "lead" }),
      thread({ id: "grandchild", parentThreadId: "child", runtimeStatus: "active" }),
      thread({ id: "bg", activity: { workflows: 0, backgroundAgents: 1, backgroundCommands: 0 } }),
      thread({ id: "ci", activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } }),
      thread({ id: "ci-read-me", isUnread: true, activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } }),
      thread({ id: "quiet" }),
      thread({ id: "finished-kid", parentThreadId: "quiet", runtimeStatus: "active", isArchived: true, archivedAt: NOW }),
    ];
    const b = buildBoard(threads, [], "p1", NOW);
    expect(b.running.map(r => r.thread.id).sort()).toEqual(["bg", "lead"]);
    // A background command after the turn is not work in progress: the thread waits, quietly,
    // unless its reply is unread: then it reads as unread.
    expect(b.inProgress.map(r => [r.thread.id, r.background]).sort()).toEqual([["ci", true], ["ci-read-me", false], ["quiet", false]]);
  });

  it("counts running children and marks a thread working only through them", () => {
    const threads = [
      thread({ id: "lead" }),
      thread({ id: "a", parentThreadId: "lead", runtimeStatus: "active" }),
      thread({ id: "b", parentThreadId: "lead" }),
      thread({ id: "b1", parentThreadId: "b", runtimeStatus: "active" }),
      thread({ id: "idle-kid", parentThreadId: "lead" }),
      thread({ id: "busy", runtimeStatus: "active" }),
      thread({ id: "busy-kid", parentThreadId: "busy", runtimeStatus: "active" }),
    ];
    const rows = new Map(buildBoard(threads, [], "p1", NOW).running.map(r => [r.thread.id, r]));
    expect(rows.get("lead")).toMatchObject({ children: 3, childrenRunning: 2, childOnly: true });
    // Its own turn running too: bb's loader stays, the label still counts the child.
    expect(rows.get("busy")).toMatchObject({ childrenRunning: 1, childOnly: false });
  });
});

describe("statusOf", () => {
  it("names the states bb's thread list distinguishes", () => {
    expect(statusOf(thread({ id: "a", runtimeStatus: "active" })).status).toBe("Working");
    expect(statusOf(thread({ id: "a", runtimeStatus: "provisioning" })).status).toBe("Starting");
    expect(statusOf(thread({ id: "a", hasPendingInteraction: true }))).toMatchObject({ status: "Needs you", attention: true });
    expect(statusOf(thread({ id: "a", status: "error" }))).toMatchObject({ status: "Failed", attention: true });
    expect(statusOf(thread({ id: "a", isUnread: true })).status).toBe("Unread");
    expect(statusOf(thread({ id: "a", indicator: "queued-waiting" })).status).toBe("Queued");
    expect(statusOf(thread({ id: "a" })).status).toBe("");
  });
});

describe("format", () => {
  it("formats next runs relative to today", () => {
    expect(formatNextRun(NOW + 2 * H, NOW)).toMatch(/^Today, 14:00$/);
    expect(formatNextRun(NOW + 24 * H, NOW)).toMatch(/^Tomorrow, 12:00$/);
    expect(formatNextRun(NOW + 3 * 24 * H, NOW)).toMatch(/^Monday, 12:00$/);
    expect(formatNextRun(NOW + 6 * 24 * H, NOW)).toMatch(/^Thursday, 12:00$/);
    expect(formatNextRun(NOW + 7 * 24 * H, NOW)).toMatch(/^6 Nov, 12:00$/);
    expect(formatNextRun(NOW - 1, NOW)).toBeNull();
    expect(formatNextRun(null, NOW)).toBeNull();
  });
  it("stamps the last message like a messenger", () => {
    expect(formatStamp(NOW - 2 * H, NOW)).toBe("10:00");
    expect(formatStamp(NOW - 24 * H, NOW)).toBe("Thu");
    expect(formatStamp(NOW - 6 * 24 * H, NOW)).toBe("Sat");
    expect(formatStamp(NOW - 7 * 24 * H, NOW)).toBe("23 Oct");
  });
  it("names days for grouped lists", () => {
    expect(formatDay(NOW - H, NOW)).toBe("Today");
    expect(formatDay(NOW - 24 * H, NOW)).toBe("Yesterday");
    expect(formatDay(NOW - 3 * 24 * H, NOW)).toBe("Tuesday");
    expect(formatDay(NOW - 8 * 24 * H, NOW)).toBe("22 Oct");
  });
  it("formats how long ago", () => {
    expect(formatAgo(NOW - 20_000, NOW)).toBe("just now");
    expect(formatAgo(NOW - 5 * 60_000, NOW)).toBe("5 min ago");
    expect(formatAgo(NOW - 3 * H, NOW)).toBe("3 h ago");
    expect(formatAgo(NOW - 26 * H, NOW)).toBe("yesterday");
    expect(formatAgo(NOW - 4 * 24 * H, NOW)).toBe("4 days ago");
  });
  it("takes the first non-empty line of a preview", () => {
    expect(firstLine("\n\n  Hello   world\nmore")).toBe("Hello world");
    expect(firstLine("**Пилот закончен.** Ни `uv`")).toBe("Пилот закончен. Ни uv");
    expect(firstLine("## Title")).toBe("Title");
  });
});

describe("latestActivity", () => {
  const turn = (text: string, extra: Record<string, unknown> = {}) => ({ type: "client/turn/requested", data: { initiator: "user", systemMessageKind: "unlabeled", input: [{ type: "text", text }], ...extra } });
  const done = (item: Record<string, unknown>) => ({ type: "item/completed", data: { item } });
  const delta = (type: string, itemId: string, text: string) => ({ type, data: { itemId, delta: text } });

  it("takes the newest of author turns, agent messages and thoughts, skipping tool steps", () => {
    expect(latestActivity([done({ type: "agentMessage", id: "a", text: "**Готово.** Всё проверил" }), turn("сделай")])).toEqual({ kind: "agent", text: "Готово. Всё проверил" });
    expect(latestActivity([turn("сделай"), done({ type: "agentMessage", id: "a", text: "x" })])).toEqual({ kind: "user", text: "сделай" });
    expect(latestActivity([done({ type: "commandExecution", id: "c", presentation: { title: "npm test" } }), done({ type: "reasoning", id: "r", summary: [], content: ["Checking the header\n\nmore"] })])).toEqual({ kind: "thinking", text: "Checking the header" });
  });

  it("pieces a streaming thought or reply together and falls back while it has no text", () => {
    const streaming = [delta("item/reasoning/textDelta", "r2", " the header"), delta("item/reasoning/textDelta", "r2", "Checking"), done({ type: "agentMessage", id: "a1", text: "раньше" })];
    expect(latestActivity(streaming)).toEqual({ kind: "thinking", text: "Checking the header" });
    expect(latestActivity([delta("item/agentMessage/delta", "a2", "Почти"), done({ type: "agentMessage", id: "a1", text: "раньше" })])).toEqual({ kind: "agent", text: "Почти" });
    expect(latestActivity([delta("item/reasoning/textDelta", "r3", "  "), done({ type: "agentMessage", id: "a1", text: "раньше" })])).toEqual({ kind: "agent", text: "раньше" });
    expect(latestActivity([done({ type: "reasoning", id: "r4", content: ["Целиком"] }), delta("item/reasoning/textDelta", "r4", "Цел")])).toEqual({ kind: "thinking", text: "Целиком" });
  });

  it("skips bb notices, non-author turns and empty items", () => {
    expect(latestActivity([turn("[bb system] @thread:thr_x completed"), turn("сам", { initiator: "agent" }), done({ type: "agentMessage", id: "e", text: "" }), turn("ок")])).toEqual({ kind: "user", text: "ок" });
    expect(latestActivity([])).toBeNull();
  });
});

describe("readDraft", () => {
  const store = (entries: Record<string, string>) => {
    const keys = Object.keys(entries);
    return { length: keys.length, key: (i: number) => keys[i] ?? null, getItem: (k: string) => entries[k] ?? null };
  };
  it("reads a thread's unsent draft from bb's promptbox storage", () => {
    const s = store({ "bb.promptbox.contents-p1-thr_a-3": JSON.stringify({ text: "\n  дописать   тесты\nещё", attachments: [] }), "bb.promptbox.contents-p1-thr_b-3": JSON.stringify({ text: "другой" }) });
    expect(readDraft("p1", "thr_a", s)).toBe("дописать тесты");
    expect(readDraft("p1", "thr_c", s)).toBeNull();
    expect(readDraft("p1", "thr_a", store({ "bb.promptbox.contents-p1-thr_a-3": "{oops" }))).toBeNull();
  });
});

import { projectTabs } from "./projects";

describe("projectTabs", () => {
  const p = (id: string, name: string, isPersonal = false) => ({ id, name, href: `/projects/${id}`, isPersonal });
  it("follows the thread list's order and hiding, leaves home out, and reports what is going on", () => {
    const projects = [p("home", "Personal", true), p("a", "Alpha"), p("b", "Beta"), p("c", "Gamma"), p("z", "Zeta")];
    const threads = [
      thread({ id: "1", projectId: "b", isUnread: true }),
      thread({ id: "2", projectId: "a", runtimeStatus: "active" }),
      thread({ id: "3", projectId: "a", hasPendingInteraction: true }),
      thread({ id: "4", projectId: "z", isUnread: true, isArchived: true, archivedAt: NOW }),
    ];
    const tabs = projectTabs(projects, threads, ["pinned", "project:b", "project:a", "threads"], ["project:c"]);
    expect(tabs.map(t => t.id)).toEqual(["b", "a", "z"]);
    expect(tabs.map(t => [t.news, t.running])).toEqual([[1, 0], [1, 1], [0, 0]]);
  });
});

describe("schedule news", () => {
  it("lights only one line per shared thread: the automation that ran last", () => {
    const threads = [thread({ id: "shared", isUnread: true })];
    const at = (id: string, lastRunAt: number | null, nextRunAt: number) => ({ id, projectId: "p1", name: id, enabled: true, nextRunAt, lastRunAt, execution: { targetThreadId: "shared" } });
    const b = buildBoard(threads, [at("first", NOW - 3 * H, NOW + H), at("latest", NOW - H, NOW + 5 * H), at("never", null, NOW + 2 * H)], "p1", NOW);
    expect(b.scheduled.map(r => [r.automation.id, r.news])).toEqual([["latest", true], ["first", false], ["never", false]]);
  });
});

describe("foldRepeats", () => {
  it("folds a day of frequent runs into its first, with the gap; a few runs stay as they are", () => {
    const M = 60_000;
    const day = (at: number) => String(Math.floor(at / (24 * H)));
    const every5 = Array.from({ length: 12 }, (_, i) => 10 * H + i * 5 * M);
    expect(foldRepeats(every5, day)).toEqual([{ at: 10 * H, every: 5 * M }]);
    expect(foldRepeats([9 * H, 13 * H, 24 * H + 9 * H], day)).toEqual([{ at: 9 * H }, { at: 13 * H }, { at: 33 * H }]);
  });
});

describe("ranRuns", () => {
  it("is today's runs, and earlier ones whose scheduled thread still has news, by time", () => {
    const dayStart = NOW - 12 * H;
    const threads = [
      thread({ id: "plan", isUnread: true }),
      thread({ id: "old", isUnread: true }),
      thread({ id: "read" }),
      thread({ id: "snoozed", isUnread: true }),
    ];
    const weekly = { triggerType: "schedule", cron: "0 9 * * 1" };
    const rows = ranRuns(
      [
        { id: "w", projectId: "p1", name: "Plan", enabled: true, nextRunAt: NOW + 100 * H, lastRunAt: NOW - 3 * H, execution: { targetThreadId: "plan" }, trigger: weekly },
        { id: "o", projectId: "p1", name: "Old", enabled: true, nextRunAt: NOW + 100 * H, lastRunAt: NOW - 30 * H, execution: { targetThreadId: "old" }, trigger: weekly },
        { id: "r", projectId: "p1", name: "Read", enabled: true, nextRunAt: NOW + 100 * H, lastRunAt: NOW - 2 * H, execution: { targetThreadId: "read" }, trigger: weekly },
        { id: "q", projectId: "p1", name: "Quiet old", enabled: true, nextRunAt: NOW + 100 * H, lastRunAt: NOW - 30 * H, execution: { targetThreadId: "read" }, trigger: weekly },
        // A one-off that ran gives its thread back to the lists: its news shows there, the line folds.
        { id: "s", projectId: "p1", name: "Snooze", enabled: false, nextRunAt: null, lastRunAt: NOW - H, execution: { targetThreadId: "snoozed" }, trigger: { triggerType: "once" } },
        // A snooze that went off is left out: the thread itself, unread in the lists, is the news.
        { id: "z", projectId: "p1", name: "snoozed: snooze", enabled: false, nextRunAt: null, lastRunAt: NOW - H, execution: { targetThreadId: "snoozed" }, trigger: { triggerType: "once" } },
        { id: "n", projectId: "p1", name: "Never ran", enabled: true, nextRunAt: NOW + H },
      ],
      threads,
      dayStart,
      NOW,
    );
    expect(rows.map(r => [r.automation.name, !!r.news])).toEqual([
      ["Old", true],
      ["Plan", true],
      ["Read", false],
      ["Snooze", false],
    ]);
  });
});

describe("buildOverview", () => {
  it("is a project board across the projects and home, with every project's next runs", () => {
    const threads = [
      thread({ id: "run", projectId: "a", runtimeStatus: "active", updatedAt: NOW - H }),
      thread({ id: "kidrun", projectId: "b", updatedAt: NOW - 2 * H }),
      thread({ id: "kid", projectId: "b", parentThreadId: "kidrun", runtimeStatus: "active" }),
      thread({ id: "unread", projectId: "a", isUnread: true, updatedAt: NOW - H }),
      thread({ id: "asks", projectId: "b", hasPendingInteraction: true, updatedAt: NOW - 5 * H }),
      thread({ id: "quiet", projectId: "a", updatedAt: NOW - 30 * H }),
      thread({ id: "gone", projectId: "a", isArchived: true, archivedAt: NOW }),
      thread({ id: "mine", projectId: "home", updatedAt: NOW - 2 * H }),
      thread({ id: "hiddenproj", projectId: "c", isUnread: true }),
    ];
    const automations = [
      { id: "x", projectId: "a", name: "Later", enabled: true, nextRunAt: NOW + 5 * H },
      { id: "y", projectId: "home", name: "Soon", enabled: true, nextRunAt: NOW + H },
      { id: "z", projectId: "a", name: "Paused elsewhere", enabled: false },
      { id: "w", projectId: "home", name: "Paused at home", enabled: false },
      { id: "v", projectId: "c", name: "Hidden project", enabled: true, nextRunAt: NOW + 2 * H },
    ];
    const o = buildOverview(threads, automations, ["a", "b"], "home", NOW);
    expect(o.running.map(r => r.thread.id)).toEqual(["run", "kidrun"]);
    // Of the projects' quiet threads, home shows only those with news; home's own all.
    expect(o.inProgress.map(r => r.thread.id).sort()).toEqual(["asks", "mine", "unread"]);
    expect(o.scheduled.map(r => r.automation.name)).toEqual(["Soon", "Later", "Paused at home"]);
    const withPins = buildOverview([
      thread({ id: "p2", projectId: "a", isPinned: true, pinnedAt: 2, runtimeStatus: "active" }),
      thread({ id: "p1", projectId: "home", isPinned: true, pinnedAt: 1 }),
      thread({ id: "p3", projectId: "c", isPinned: true, pinnedAt: 3 }),
    ], [], ["a"], "home", NOW);
    expect(withPins.pinned.map(r => r.thread.id)).toEqual(["p1", "p2"]);
    expect(withPins.running).toEqual([]);
    // An automation's own thread stays under Scheduled; after a one-off run it is back in Idle.
    const ov = buildBoard(
      [thread({ id: "bound", projectId: "a", isUnread: true }), thread({ id: "ran", projectId: "a", isUnread: true })],
      [
        { id: "q", projectId: "a", name: "Daily", enabled: true, nextRunAt: NOW + H, execution: { targetThreadId: "bound" } },
        { id: "s", projectId: "a", name: "Ran", enabled: false, nextRunAt: null, lastRunAt: NOW - H, execution: { targetThreadId: "ran" }, trigger: { triggerType: "once" } },
      ],
      "a",
      NOW,
    );
    expect(ov.inProgress.map(r => r.thread.id)).toEqual(["ran"]);
  });
});

describe("scheduleDays", () => {
  it("lays the schedule out as a week: news, then each day, then paused", () => {
    const line = (name: string, nextRunAt: number | null, extra: object = {}) => ({
      automation: { id: name, projectId: "p1", name, enabled: true, nextRunAt, ...extra },
      thread: null,
    });
    const days = scheduleDays(
      [
        { ...line("Report", NOW + 30 * H), news: true },
        line("Soon", NOW + H),
        line("Night", NOW + 14 * H),
        line("Tomorrow", NOW + 26 * H),
        line("Next week", NOW + 8 * 24 * H),
        line("Off", NOW + H, { enabled: false }),
      ],
      NOW,
      formatRunDay,
    );
    expect(days.map(d => [d.label, d.rows.map(r => r.automation.name), !!d.later])).toEqual([
      ["New", ["Report"], false],
      ["Today", ["Soon"], false],
      ["Tomorrow", ["Night", "Tomorrow"], false],
      ["Saturday, 7 Nov", ["Next week"], true],
      ["Paused", ["Off"], true],
    ]);
  });
});

describe("moving recurring schedules", () => {
  it("shifts a cron by whole days where the rule can move", () => {
    expect(cronShiftDays("0 9 * * 5", 3)).toBe("0 9 * * 1");
    expect(cronShiftDays("0 9 * * 2,5", 1)).toBe("0 9 * * 3,6");
    expect(cronShiftDays("0 9 * * 1-3", -1)).toBe("0 9 * * 0,1,2");
    expect(cronShiftDays("0 11 * * 0#4", 1)).toBe("0 11 * * 1#4");
    expect(cronShiftDays("0 10 */2 * *", 1)).toBe("0 10 2-31/2 * *");
    expect(cronShiftDays("0 10 2-31/2 * *", 1)).toBe("0 10 1-31/2 * *");
    expect(cronShiftDays("0 10 4 * *", 2)).toBe("0 10 6 * *");
    expect(cronShiftDays("0 10 28 * *", 3)).toBeNull();
    expect(cronShiftDays("0 2 * * *", 1)).toBeNull();
    expect(cronShiftDays("0 10 4,18 * *", 1)).toBe("0 10 5,19 * *");
    expect(cronShiftDays("0 9 * 1 *", 1)).toBeNull();
  });
  it("sets a cron's time and counts calendar days", () => {
    expect(cronSetTime("0 9 * * 5", 14, 30)).toBe("30 14 * * 5");
    expect(cronSetTime("*/5 * * * *", 14, 30)).toBeNull();
    expect(dayDelta(NOW, NOW + 30 * H)).toBe(1);
    expect(dayDelta(NOW, NOW - 13 * H)).toBe(-1);
  });
});

describe("moveProject", () => {
  const order = ["pinned", "project:a", "project:h", "project:b", "project:c", "threads"];
  it("moves a project before another, keeping pins, hidden projects and threads in place", () => {
    expect(moveProject(order, ["a", "b", "c"], "c", "a")).toEqual(["pinned", "project:c", "project:a", "project:b", "project:h", "threads"]);
  });
  it("moves a project to the end", () => {
    expect(moveProject(order, ["a", "b", "c"], "a", null)).toEqual(["pinned", "project:b", "project:c", "project:a", "project:h", "threads"]);
  });
  it("places projects the list never ordered before threads", () => {
    expect(moveProject(["pinned", "threads"], ["a", "b"], "b", "a")).toEqual(["pinned", "project:b", "project:a", "threads"]);
  });
});


describe("formatNextRunShort", () => {
  const now = new Date(2026, 11, 1, 14, 0).getTime(); // Tue 1 Dec
  it("is the time today, the weekday and time within the week, the date later", () => {
    expect(formatNextRunShort(new Date(2026, 11, 1, 21, 0).getTime(), now)).toBe("21:00");
    expect(formatNextRunShort(new Date(2026, 11, 3, 10, 0).getTime(), now)).toBe("Thu 10:00");
    expect(formatNextRunShort(new Date(2026, 11, 14, 9, 0).getTime(), now)).toBe("14 Dec");
  });
});

describe("cronOccurrences", () => {
  const from = new Date(2026, 11, 5, 15, 0).getTime(); // Sat 5 Dec 15:00
  const to = new Date(2026, 11, 19, 23, 59).getTime();
  const days = (cron: string) => cronOccurrences(cron, from, to)!.map(at => { const d = new Date(at); return `${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`; });
  it("expands daily, weekday lists and nth weekdays over two weeks", () => {
    expect(days("0 2 * * *")).toHaveLength(14);
    expect(days("0 9 * * 2,5")).toEqual(["8 9:00", "11 9:00", "15 9:00", "18 9:00"]);
    expect(days("0 11 * * 0#4")).toEqual([]);
    expect(cronOccurrences("0 11 * * 0#4", from, new Date(2026, 11, 31).getTime())!.map(at => new Date(at).getDate())).toEqual([27]);
  });
  it("reads day-of-month lists and steps, and gives up on what it does not know", () => {
    expect(days("0 10 4,18 * *")).toEqual(["18 10:00"]);
    expect(days("0 10 */3 * *")).toEqual(["7 10:00", "10 10:00", "13 10:00", "16 10:00", "19 10:00"]);
    expect(cronOccurrences("0 9 L * *", from, to)).toBeNull();
  });
});

describe("automation marks on thread rows", () => {
  const automations = [
    { id: "w", projectId: "p1", name: "Watcher", enabled: true, nextRunAt: NOW + 2 * H, execution: { targetThreadId: "watch" } },
    { id: "r", projectId: "p1", name: "Report", enabled: true, nextRunAt: NOW + 5 * H, lastRunThreadId: "run2", execution: { mode: "agent" } },
  ] as never[];
  it("puts next-run chips only on the thread an automation writes into", () => {
    const b = buildBoard([thread({ id: "watch", isPinned: true }), thread({ id: "run2", originPluginId: "automations", isPinned: true })], automations, "p1", NOW);
    const byId = new Map(b.pinned.map(r => [r.thread.id, r] as const));
    expect(byId.get("watch")!.runs.map(r => r.name)).toEqual(["Watcher"]);
    expect(byId.get("run2")!.runs).toEqual([]);
  });
  it("names the automation that started a thread: its last run, else the project's only per-run one", () => {
    expect(spawnedBy(thread({ id: "run2", originPluginId: "automations" }), automations)).toBe("Report");
    expect(spawnedBy(thread({ id: "run1", originPluginId: "automations" }), automations)).toBe("Report");
    expect(spawnedBy(thread({ id: "mine" }), automations)).toBeNull();
    const two = [...automations, { id: "s", projectId: "p1", name: "Second", enabled: true, execution: { mode: "agent" } }] as never[];
    expect(spawnedBy(thread({ id: "run1", originPluginId: "automations" }), two)).toBe("Automation");
  });
});

describe("the sidebar's schedule inside a thread", () => {
  it("lists the automations of that thread only, soonest first, paused last, fired snoozes gone", () => {
    const automations = [
      { id: "weekly", name: "План недели", enabled: true, nextRunAt: NOW + 5 * H, execution: { targetThreadId: "t" } },
      { id: "snooze", name: "t: snooze", enabled: true, nextRunAt: NOW + 2 * H, trigger: { triggerType: "once" }, execution: { targetThreadId: "t" } },
      { id: "fired", name: "t: snooze", enabled: true, nextRunAt: NOW - H, trigger: { triggerType: "once" }, execution: { targetThreadId: "t" } },
      { id: "paused", name: "Paused", enabled: false, nextRunAt: NOW + H, execution: { targetThreadId: "t" } },
      { id: "script", name: "Moderation", enabled: true, nextRunAt: NOW + 3 * H, lastRunThreadId: "t", execution: { mode: "script" } },
      { id: "other", name: "Elsewhere", enabled: true, nextRunAt: NOW + H, execution: { targetThreadId: "u" } },
    ] as never[];
    expect(threadAutomations(automations, "t", NOW).map(a => (a as { id: string }).id)).toEqual(["snooze", "script", "weekly", "paused"]);
    expect(threadAutomations(automations, "none", NOW)).toEqual([]);
  });
  it("lists the last run of each of its automations, oldest first, without snoozes or never-run ones", () => {
    const automations = [
      { id: "weekly", name: "План недели", lastRunAt: NOW - 2 * H, execution: { targetThreadId: "t" } },
      { id: "script", name: "Moderation", lastRunAt: NOW - 5 * H, lastRunThreadId: "t", execution: { mode: "script" } },
      { id: "snooze", name: "t: snooze", lastRunAt: NOW - H, trigger: { triggerType: "once" }, execution: { targetThreadId: "t" } },
      { id: "fresh", name: "Never ran", lastRunAt: null, execution: { targetThreadId: "t" } },
      { id: "other", name: "Elsewhere", lastRunAt: NOW - H, execution: { targetThreadId: "u" } },
    ] as never[];
    expect(threadLastRuns(automations, "t").map(a => (a as { id: string }).id)).toEqual(["script", "weekly"]);
  });
});

describe("home keeps a project's thread for a day after its last message", () => {
  it("shows a quiet thread with a message 20 minutes ago, not one from 30 hours ago", () => {
    const threads = [
      thread({ id: "fresh", projectId: "a", updatedAt: NOW - 20 * 60 * 1000 }),
      thread({ id: "stale", projectId: "a", updatedAt: NOW - 30 * H }),
      // Read just now, but its last message is old: it stays in its project.
      thread({ id: "touched", projectId: "a", updatedAt: NOW - 60 * 1000, latestAttentionAt: NOW - 30 * H }),
    ];
    const o = buildOverview(threads, [], ["a"], "home", NOW);
    expect(o.inProgress.map(r => r.thread.id)).toEqual(["fresh"]);
    expect(o.quiet!.map(r => r.thread.id).sort()).toEqual(["stale", "touched"]);
  });
});

describe("a one-off set again after its run", () => {
  it("keeps its thread in the schedule while the next run is ahead", () => {
    const rearmed = { id: "ip", projectId: "p1", name: "ИП: регулярная проверка", enabled: true, nextRunAt: NOW + 5 * 24 * H, lastRunAt: NOW - 8 * 24 * H, execution: { targetThreadId: "ip" }, trigger: { triggerType: "once" } } as never;
    expect(residentThreadIds([rearmed])).toEqual(["ip"]);
    const b = buildBoard([thread({ id: "ip" })], [rearmed], "p1", NOW);
    expect([...b.running, ...b.inProgress].map(r => r.thread.id)).toEqual([]);
  });
});

describe("automationRunSeq", () => {
  const turn = (seq: number, text: string) => ({ type: "client/turn/requested", seq, data: { input: [{ type: "text", text }] } });
  it("finds the newest message a given automation sent", () => {
    const newestFirst = [
      turn(30, "a reply from the author"),
      turn(20, "[bb automation due:auto_b]\n\nOther"),
      turn(10, "[bb automation due:auto_a]\n\nCheck"),
      turn(5, "[bb automation due:auto_a]\n\nCheck"),
    ];
    expect(automationRunSeq(newestFirst, "auto_a")).toBe(10);
    expect(automationRunSeq(newestFirst, "auto_c")).toBeNull();
  });
});

describe("threadPlan", () => {
  const now = new Date(2026, 11, 15, 8, 0).getTime(); // Tue
  const at = (d: number, h: number, m = 0) => new Date(2026, 11, d, h, m).getTime();
  const sched = (id: string, cron: string, nextRunAt: number) => ({ id, projectId: "p", name: id, enabled: true, nextRunAt, trigger: { triggerType: "schedule", cron, timezone: "Europe/Moscow" } }) as never;
  it("puts each run under its day, saying the rhythm only on an automation's first run", () => {
    const plan = threadPlan([
      sched("pub", "0 11 * * *", at(15, 11)),
      sched("report", "0 12 * * 1", at(21, 12)),
      { id: "look", projectId: "p", name: "look", enabled: true, nextRunAt: at(17, 12), trigger: { triggerType: "once", runAt: at(17, 12) } } as never,
      { id: "off", projectId: "p", name: "off", enabled: false, nextRunAt: at(16, 9), trigger: { triggerType: "schedule", cron: "0 9 * * *" } } as never,
    ], now);
    const days = plan.days.map(d => d.runs.map(r => `${r.automation.id}${r.rhythm ? ` ${r.rhythm}` : ""}`));
    expect(days).toEqual([["pub daily"], ["pub"], ["pub", "look"], ["pub"], ["pub"], ["pub"], ["pub", "report weekly"]]);
    expect(plan.paused.map(a => a.id)).toEqual(["off"]);
  });
  it("folds several runs a day into the first with their gap", () => {
    const plan = threadPlan([sched("poll", "0 */6 * * *", at(15, 12))], now, 1);
    expect(plan.days[0].runs).toMatchObject([{ at: at(15, 12), every: 6 * 3_600_000, rhythm: "daily" }]);
  });
  it("names the rhythm of weekday crons", () => {
    expect(cronRhythm(sched("x", "0 9 * * 4,1", 0))).toBe("every Mon, Thu");
    expect(cronRhythm(sched("w", "0 12 * * 1", 0))).toBe("weekly");
    expect(cronRhythm(sched("y", "0 9 1 * *", 0))).toBeUndefined();
  });
});
