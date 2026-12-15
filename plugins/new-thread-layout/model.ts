import type { Automation } from "./contracts";

/** The subset of bb's sidebar thread this board reads; keeps the model testable without the SDK. */
export interface BoardThread {
  id: string;
  projectId: string;
  href: string;
  displayTitle: string;
  parentThreadId: string | null;
  status: string;
  runtimeStatus: string;
  indicator: string;
  hasPendingInteraction: boolean;
  isUnread: boolean;
  isPinned: boolean;
  pinnedAt?: number | null;
  /** bb's own order of pinned threads (the sidebar's, and what reordering pins changes). */
  pinSortKey?: string | null;
  isArchived: boolean;
  archivedAt: number | null;
  isHidden: boolean;
  updatedAt: number;
  /** When the thread last had something worth reading (a message, a finished turn). */
  latestAttentionAt?: number;
  /** Live background work in the thread (bb's sidebar activity counts). */
  activity?: { workflows: number; backgroundAgents: number; backgroundCommands: number };
  /** The plugin that started the thread: "automations" for a thread an automation's run made. */
  originPluginId?: string | null;
}

export interface BoardRow {
  thread: BoardThread;
  /** Short status text drawn beside bb's glyph; empty when the thread is quietly idle. */
  status: string;
  /** Accented status: the thread needs the author. */
  attention: boolean;
  /** The agent's turn is in progress here, or in a background agent, workflow or child thread. */
  working: boolean;
  /**
   * The turn is over but a background command (CI watch, a long build) still runs: the thread waits
   * on something external. It stays quiet and out of "Waiting for you" until the agent wakes again.
   * An unread reply wins: the thread then reads as unread, not as waiting.
   */
  background: boolean;
  /** Child threads under this root. */
  children: number;
  /** Descendant threads where an agent is working right now. */
  childrenRunning: number;
  /** An automation's thread the author took back, now quiet: when it returns to the schedule. */
  returnsAt?: number;
  /** Working only through descendants: the thread's own agent is idle. */
  childOnly: boolean;
  /** Next run of an automation bound to this thread, epoch ms. */
  nextRunAt: number | null;
  automationNames: string[];
  /**
   * The enabled automations that write into this very thread, with their next runs, soonest first:
   * the row's schedule chips (a long-running watcher). Not those that start a new thread each run.
   */
  runs: { id: string; name: string; nextRunAt: number | null }[];
  /** The automation whose run started this thread ("Automation" when it cannot tell which); else null. */
  spawnedBy: string | null;
}

export interface ScheduledRow {
  automation: Automation;
  /** The bound thread when it is listed in the project, for navigation. */
  thread: BoardThread | null;
  /**
   * This line carries its thread's news (unread, or at work). When several automations share a
   * thread, only one line does: the one that ran last, whose report it most likely is.
   */
  news?: boolean;
}

export interface Board {
  pinned: BoardRow[];
  /** Root threads where an agent is working, in the thread itself or in any of its descendants. */
  running: BoardRow[];
  /** The other unarchived root threads. */
  inProgress: BoardRow[];
  scheduled: ScheduledRow[];
  /** Threads that live under Scheduled (an automation's own), unarchived and unpinned: for "All threads". */
  resident: BoardRow[];
  /** Home only: the projects' quiet threads left out of `inProgress` (see `isLastActivity`). */
  quiet?: BoardRow[];
}

/** Home's Last activity reaches back a day: what was active today. */
export const LAST_ACTIVITY_MS = 24 * 60 * 60 * 1000;

/**
 * A thread worth seeing across projects: it has news (unread, or asks for the author), or its last
 * message is under a day old (bb's latestAttentionAt; read or pin changes do not count).
 */
export function isLastActivity(r: BoardRow, now: number): boolean {
  return r.attention || r.thread.isUnread || now - (r.thread.latestAttentionAt || r.thread.updatedAt) < LAST_ACTIVITY_MS;
}

/** Runtime states in which the thread's agent is at work. */
export const WORKING = new Set(["active", "starting", "stopping", "provisioning", "waiting-for-host"]);

export function statusOf(t: BoardThread): Pick<BoardRow, "status" | "attention" | "working"> {
  const working = WORKING.has(t.runtimeStatus);
  if (t.hasPendingInteraction || t.indicator === "waiting-for-input") return { status: "Needs you", attention: true, working };
  if (working) return { status: t.runtimeStatus === "provisioning" || t.runtimeStatus === "waiting-for-host" ? "Starting" : "Working", attention: false, working };
  if (t.status === "error" || t.indicator === "unread-error") return { status: "Failed", attention: true, working: false };
  if (t.indicator === "queued-failed") return { status: "Queue failed", attention: true, working: false };
  if (t.indicator === "queued-waiting") return { status: "Queued", attention: false, working: false };
  if (t.isUnread) return { status: "Unread", attention: false, working: false };
  if (t.indicator === "plan-mode") return { status: "Plan", attention: false, working: false };
  if (t.indicator === "draft" || t.indicator === "working-draft") return { status: "Draft", attention: false, working: false };
  return { status: "", attention: false, working: false };
}

/**
 * The automation that started a thread, for a thread an automation's run made: the one whose last run
 * it is, else the project's only automation that starts a new thread each run, else "Automation".
 */
export function spawnedBy(thread: BoardThread, automations: readonly Automation[]): string | null {
  if (thread.originPluginId !== "automations") return null;
  const last = automations.find(a => a.lastRunThreadId === thread.id);
  if (last) return last.name;
  const perRun = automations.filter(a => a.projectId === thread.projectId && !a.execution?.targetThreadId && a.execution?.mode !== "script");
  return perRun.length === 1 ? perRun[0].name : "Automation";
}

/** Automation thread binding: the target thread, else the latest run thread of a per-run automation. */
export function boundThreadId(a: Automation): string | null {
  return a.execution?.targetThreadId ?? a.lastRunThreadId ?? null;
}

/**
 * The existing thread an automation writes into: its target thread, or the thread a script
 * automation works through. Such a thread belongs to the schedule: it shows only there (unless
 * pinned). A one-off automation holds it while a run is still ahead (enabled, with a next run), even
 * when it ran before and was set again; once no run is left it is an ordinary thread again. The fresh thread of a per-run agent
 * automation is a thread like any other.
 */
export function residentThreadId(a: Automation): string | null {
  if (a.trigger?.triggerType === "once" && (a.enabled === false || a.nextRunAt == null)) return null;
  return a.execution?.targetThreadId ?? (a.execution?.mode === "script" ? a.lastRunThreadId ?? null : null);
}

/** Every existing thread some automation writes into (see residentThreadId). */
export function residentThreadIds(automations: readonly Automation[]): string[] {
  return [...new Set(automations.map(residentThreadId).filter((id): id is string => !!id))];
}

/** How long a thread the author took back stays in the lists after their last message once it is quiet. */
export const TAKEN_HOLD_MS = 60 * 60 * 1000;

/**
 * Resident threads the author has taken back: they wrote there after the automation's last run, so
 * the thread is theirs again and stays in the ordinary lists while an agent works there, while its
 * reply is unread or it asks for them, and for an hour after their last message. Then it returns to
 * the schedule (as it does when the next run writes into it). `authorTurns` holds the author's
 * latest own turn per thread. The value is when a quiet thread goes back, null while it is live.
 */
export function takenOver(
  automations: readonly Automation[],
  authorTurns: ReadonlyMap<string, number | null> | undefined,
  threads: readonly BoardThread[],
  now: number,
): Map<string, number | null> {
  const taken = new Map<string, number | null>();
  if (!authorTurns) return taken;
  const byId = new Map(threads.map(t => [t.id, t] as const));
  // The last time an automation wrote into the thread (finished one-offs included) or was set on it:
  // a snooze, or a run scheduled just now, puts the thread away from that moment.
  const ranAt = new Map<string, number>();
  for (const a of automations) {
    const id = a.execution?.targetThreadId ?? residentThreadId(a);
    const at = Math.max(a.lastRunAt ?? -Infinity, a.createdAt ?? -Infinity);
    if (id && at > -Infinity) ranAt.set(id, Math.max(ranAt.get(id) ?? -Infinity, at));
  }
  for (const id of residentThreadIds(automations)) {
    const run = ranAt.get(id) ?? -Infinity;
    const turn = authorTurns.get(id);
    if (turn == null || turn <= run) continue;
    const t = byId.get(id);
    const live = !!t && (selfWorking(t) || t.isUnread || statusOf(t).attention);
    if (live) taken.set(id, null);
    else if (now < turn + TAKEN_HOLD_MS) taken.set(id, turn + TAKEN_HOLD_MS);
  }
  return taken;
}

/**
 * Schedule lines whose thread has news (unread) or is at work go first, newest activity first, so a
 * finished run's report waits on top until it is read instead of sinking to its next run date. The
 * rest keep their order: upcoming runs by time, then paused ones. A thread the author has taken
 * back shows its news in the lists, not here.
 */
function newsFirst(input: ScheduledRow[], taken: ReadonlyMap<string, unknown>): ScheduledRow[] {
  const hasNews = (r: ScheduledRow) => !!r.thread && !r.thread.isArchived && !taken.has(r.thread.id) && (r.thread.isUnread || selfWorking(r.thread));
  // One line per thread carries the news: a running run first, else the latest run, else the soonest next run.
  const carrier = new Map<string, ScheduledRow>();
  const better = (a: Automation, b: Automation) =>
    Number(a.lastRunStatus === "running") - Number(b.lastRunStatus === "running") ||
    (a.lastRunAt ?? -Infinity) - (b.lastRunAt ?? -Infinity) ||
    (b.nextRunAt ?? Infinity) - (a.nextRunAt ?? Infinity);
  for (const r of input) {
    if (!hasNews(r)) continue;
    const best = carrier.get(r.thread!.id);
    if (!best || better(r.automation, best.automation) > 0) carrier.set(r.thread!.id, r);
  }
  const rows = input.map(r => ({ ...r, news: carrier.get(r.thread?.id ?? "") === r }));
  const live = (r: ScheduledRow) => !!r.news;
  const at = (r: ScheduledRow) => (r.thread ? r.thread.latestAttentionAt || r.thread.updatedAt : 0);
  return [...rows.filter(live).sort((a, b) => at(b) - at(a)), ...rows.filter(r => !live(r))];
}

/** Switched off by the author (not a one-off that has already run, which bb also leaves disabled). */
function paused(a: Automation): boolean {
  return a.enabled === false && !(a.trigger?.triggerType === "once" && a.lastRunAt != null);
}

/** An agent works: its turn is in progress, or a background agent or workflow (delegated work). */
function selfWorking(t: BoardThread): boolean {
  if (t.isArchived) return false;
  const a = t.activity;
  return WORKING.has(t.runtimeStatus) || !!(a && (a.workflows || a.backgroundAgents));
}

/** Only a background command is left after the turn: waiting on something external. */
function backgroundOnly(t: BoardThread): boolean {
  return !t.isArchived && !WORKING.has(t.runtimeStatus) && !!t.activity?.backgroundCommands;
}

export function buildBoard(
  threads: readonly BoardThread[],
  automations: readonly Automation[],
  projectId: string,
  now: number,
  authorTurns?: ReadonlyMap<string, number | null>,
): Board {
  const mine = threads.filter(t => t.projectId === projectId && !t.isHidden);
  const children = new Map<string, number>();
  const kids = new Map<string, BoardThread[]>();
  for (const t of mine) {
    if (!t.parentThreadId || t.isArchived) continue;
    children.set(t.parentThreadId, (children.get(t.parentThreadId) ?? 0) + 1);
    const list = kids.get(t.parentThreadId) ?? [];
    list.push(t);
    kids.set(t.parentThreadId, list);
  }
  // Work anywhere under a thread counts as the thread running.
  const runningMemo = new Map<string, boolean>();
  const runningTree = (t: BoardThread, seen: Set<string> = new Set()): boolean => {
    const known = runningMemo.get(t.id);
    if (known !== undefined) return known;
    if (seen.has(t.id)) return false;
    seen.add(t.id);
    const result = selfWorking(t) || (kids.get(t.id) ?? []).some(k => runningTree(k, seen));
    runningMemo.set(t.id, result);
    return result;
  };
  const bound = new Map<string, { names: string[]; nextRunAt: number | null; runs: BoardRow["runs"] }>();
  for (const a of automations) {
    const id = boundThreadId(a);
    if (!a.enabled || !id) continue;
    const entry = bound.get(id) ?? { names: [], nextRunAt: null, runs: [] };
    entry.names.push(a.name);
    // Chips only where the next runs come back: the automation's target thread, or a script's.
    if (a.execution?.targetThreadId === id || (a.execution?.mode === "script" && a.lastRunThreadId === id)) {
      entry.runs.push({ id: a.id, name: a.name, nextRunAt: a.nextRunAt ?? null });
      entry.runs.sort((x, y) => (x.nextRunAt ?? Infinity) - (y.nextRunAt ?? Infinity));
    }
    const next = a.nextRunAt ?? null;
    if (next !== null && (entry.nextRunAt === null || next < entry.nextRunAt)) entry.nextRunAt = next;
    bound.set(id, entry);
  }
  const runningBelow = (t: BoardThread, seen: Set<string> = new Set()): number => {
    if (seen.has(t.id)) return 0;
    seen.add(t.id);
    return (kids.get(t.id) ?? []).reduce((n, k) => n + (selfWorking(k) ? 1 : 0) + runningBelow(k, seen), 0);
  };
  const taken = takenOver(automations, authorTurns, threads, now);
  const row = (thread: BoardThread): BoardRow => {
    const b = bound.get(thread.id);
    const status = statusOf(thread);
    const working = status.working || (!thread.isArchived && runningTree(thread));
    return {
      thread,
      ...status,
      working,
      background: !working && !thread.isUnread && backgroundOnly(thread),
      children: children.get(thread.id) ?? 0,
      childrenRunning: thread.isArchived ? 0 : runningBelow(thread),
      childOnly: working && !status.working && !selfWorking(thread),
      nextRunAt: b?.nextRunAt ?? null,
      automationNames: b?.names ?? [],
      runs: b?.runs ?? [],
      // A watcher thread an automation keeps writing into is marked by its chips, not by where it began.
      spawnedBy: b?.runs.length ? null : spawnedBy(thread, automations),
      ...(taken.get(thread.id) ? { returnsAt: taken.get(thread.id)! } : {}),
    };
  };
  const roots = mine.filter(t => t.parentThreadId === null);
  const byId = new Map(mine.map(t => [t.id, t] as const));

  // A pinned child thread is pinned too: the author chose to keep an eye on it themselves.
  // In bb's pin order, as the sidebar shows them.
  const pinned = mine
    .filter(t => t.isPinned && !t.isArchived)
    .sort(pinOrder)
    .map(row);

  // A recurring automation's own thread lives under Scheduled only, its running and unread state
  // shown on that line; pinning it, or writing in it after its last run, brings it back into the
  // lists. Other bound threads (a one-off run) are listed like any thread, with the next run as the
  // clock in the left slot.
  const resident = new Set(residentThreadIds(automations).filter(id => !taken.has(id)));
  const open = roots
    .filter(t => !t.isArchived && !t.isPinned && !resident.has(t.id))
    .map(row)
    .sort((a, b) => Number(b.attention) - Number(a.attention) || b.thread.updatedAt - a.thread.updatedAt);
  const residentRows = roots.filter(t => !t.isArchived && !t.isPinned && resident.has(t.id)).map(row);
  const running = open.filter(r => r.working);
  const inProgress = open.filter(r => !r.working);

  // Upcoming runs by time, then paused automations so they can be resumed from here.
  const upcoming = automations
    .filter(a => a.enabled !== false && a.nextRunAt != null && a.nextRunAt >= now)
    .sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0));
  const off = automations.filter(paused).sort((a, b) => a.name.localeCompare(b.name));
  const scheduled = newsFirst([...upcoming, ...off].map(a => ({ automation: a, thread: byId.get(boundThreadId(a) ?? "") ?? null })), taken);

  return { pinned, running, inProgress, scheduled, resident: residentRows };
}

/**
 * The home screen: the same board as a project's. Running and Pinned come from every given project
 * plus home's own (bb's personal project); of the other threads, home shows its own and the
 * projects' ones with news (unread, or asking), since every project's quiet threads together are
 * too many to read. Every shown project's next runs and home's paused automations.
 */
export function buildOverview(
  threads: readonly BoardThread[],
  automations: readonly Automation[],
  projectIds: readonly string[],
  homeProjectId: string | null,
  now: number,
  authorTurns?: ReadonlyMap<string, number | null>,
): Board {
  const ids = [...projectIds, ...(homeProjectId ? [homeProjectId] : [])];
  const boards = ids.map(id => buildBoard(threads, automations.filter(a => a.projectId === id), id, now, authorTurns));
  const all = (pick: (b: Board) => BoardRow[]) => boards.flatMap(pick);
  const open = (a: BoardRow, b: BoardRow) => Number(b.attention) - Number(a.attention) || b.thread.updatedAt - a.thread.updatedAt;
  const byId = new Map(threads.map(t => [t.id, t] as const));
  const shown = new Set(ids);
  const upcoming = automations
    .filter(a => shown.has(a.projectId))
    .filter(a => a.enabled !== false && a.nextRunAt != null && a.nextRunAt >= now)
    .sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0));
  const off = automations.filter(a => paused(a) && a.projectId === homeProjectId);
  return {
    pinned: all(b => b.pinned).sort((a, b) => pinOrder(a.thread, b.thread)),
    running: all(b => b.running).sort(open),
    // A project's thread joins home while it has news, and for a day after its last message; the
    // others wait in `quiet` for "All threads".
    inProgress: boards.flatMap((b, i) => (ids[i] === homeProjectId ? b.inProgress : b.inProgress.filter(r => isLastActivity(r, now)))),
    quiet: boards.flatMap((b, i) => (ids[i] === homeProjectId ? [] : b.inProgress.filter(r => !isLastActivity(r, now)))),
    resident: all(b => b.resident),
    scheduled: newsFirst([...upcoming, ...off].map(a => ({ automation: a, thread: byId.get(boundThreadId(a) ?? "") ?? null })), takenOver(automations, authorTurns, threads, now)),
  };
}

/**
 * Runs that came in, for today above the schedule's now line: every run since `dayStart`, and an
 * earlier one whose thread still has news; a snooze that went off is left out. `news` marks the lines shown as they are (a thread that
 * lives under Scheduled, unread or at work, one line per thread); the rest fold away. A thread back
 * in the ordinary lists (taken over, or after a one-off) shows its news there instead. By time, as a
 * calendar reads.
 */
export function ranRuns(
  automations: readonly Automation[],
  threads: readonly BoardThread[],
  dayStart: number,
  now: number,
  authorTurns?: ReadonlyMap<string, number | null>,
): ScheduledRow[] {
  const byId = new Map(threads.map(t => [t.id, t] as const));
  const taken = takenOver(automations, authorTurns, threads, now);
  const resident = new Set(residentThreadIds(automations));
  const rows = newsFirst(
    // A snooze that went off is not news of the schedule: its thread is back in the lists, unread.
    automations.filter(a => a.lastRunAt != null && !isSnooze(a)).map(a => ({ automation: a, thread: byId.get(boundThreadId(a) ?? "") ?? null })),
    taken,
  ).map(r => ({ ...r, news: !!r.news && resident.has(r.thread!.id) }));
  return rows
    .filter(r => r.news || r.automation.lastRunAt! >= dayStart)
    .sort((a, b) => a.automation.lastRunAt! - b.automation.lastRunAt!);
}

/** A snooze this plugin made (see snooze.tsx): a one-off named "<thread>: snooze". */
/**
 * The automations of one thread, for the sidebar while it is open: the ones that write into it (an
 * agent automation's thread, a snooze) and the one whose last run made or lives in it. Soonest first,
 * paused ones last; a one-off that already ran (a fired snooze) is gone.
 */
export function threadAutomations(automations: readonly Automation[], threadId: string, now: number): Automation[] {
  return automations
    .filter(a => a.execution?.targetThreadId === threadId || a.lastRunThreadId === threadId)
    .filter(a => a.trigger?.triggerType !== "once" || (a.enabled !== false && a.nextRunAt != null && a.nextRunAt >= now))
    .sort((x, y) => (x.enabled === false ? Infinity : (x.nextRunAt ?? Infinity)) - (y.enabled === false ? Infinity : (y.nextRunAt ?? Infinity)));
}

/** The last run of each of a thread's automations, oldest first: what already came in there. Snoozes are not runs. */
export function threadLastRuns(automations: readonly Automation[], threadId: string): Automation[] {
  return automations
    .filter(a => (a.execution?.targetThreadId === threadId || a.lastRunThreadId === threadId) && a.lastRunAt != null && !isSnooze(a))
    .sort((x, y) => x.lastRunAt! - y.lastRunAt!);
}

export function isSnooze(a: Automation): boolean {
  return a.trigger?.triggerType === "once" && a.name.endsWith(": snooze");
}

export interface ScheduleDay {
  /** "New", "Today", "Tomorrow", a weekday, "Monday, 14 Dec", or "Paused". */
  label: string;
  rows: ScheduledRow[];
  /** Past the coming week (runs 7+ days ahead) or paused: behind "Show N more". */
  later?: boolean;
}

/** Calendar days from today to `at`: 0 today, 1 tomorrow. */
function daysAhead(at: number, now: number): number {
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((new Date(at).setHours(0, 0, 0, 0) - today.getTime()) / (24 * 60 * 60 * 1000));
}

/**
 * The schedule as a week calendar: lines with news first ("New"), then upcoming runs under their
 * day, then paused automations.
 */
export function scheduleDays(rows: readonly ScheduledRow[], now: number, dayLabel: (at: number, now: number) => string): ScheduleDay[] {
  const days: ScheduleDay[] = [];
  const push = (label: string, row: ScheduledRow, later = false) => {
    const last = days[days.length - 1];
    if (last?.label === label) last.rows.push(row);
    else days.push({ label, rows: [row], ...(later ? { later } : {}) });
  };
  for (const r of rows.filter(r => r.news)) push("New", r);
  const rest = rows.filter(r => !r.news);
  const upcoming = rest.filter(r => r.automation.enabled !== false && r.automation.nextRunAt != null && r.automation.nextRunAt >= now);
  upcoming.sort((a, b) => (a.automation.nextRunAt ?? 0) - (b.automation.nextRunAt ?? 0));
  for (const r of upcoming) push(dayLabel(r.automation.nextRunAt!, now), r, daysAhead(r.automation.nextRunAt!, now) >= 7);
  for (const r of rest.filter(r => !upcoming.includes(r))) push("Paused", r, true);
  return days;
}

/** bb's pin order: its sort key, else when the thread was pinned. */
function pinOrder(a: BoardThread, b: BoardThread): number {
  if (a.pinSortKey && b.pinSortKey) return a.pinSortKey < b.pinSortKey ? -1 : a.pinSortKey > b.pinSortKey ? 1 : 0;
  return (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0);
}

/** Calendar days from one moment's day to another's, local time. */
export function dayDelta(from: number, to: number): number {
  const a = new Date(from).setHours(0, 0, 0, 0);
  const b = new Date(to).setHours(0, 0, 0, 0);
  return Math.round((b - a) / (24 * 60 * 60 * 1000));
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/**
 * A five-field cron moved by whole days, as a recurring automation dragged to another day: weekdays
 * shift by the same delta ("1,3" → "2,4"), the nth weekday too ("0#4" → "1#4"), an every-N-days
 * rule shifts its start, a fixed day of the month moves within the month. Null when the rule cannot
 * move that way: daily rules (nothing to move), months, or forms this does not read.
 */
export function cronShiftDays(cron: string, delta: number): string | null {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5 || !delta) return delta ? null : cron;
  const [m, h, dom, mon, dow] = f;
  if (mon !== "*") return null;
  if (dom === "*" && dow === "*") return null;
  if (dom === "*") {
    const out: string[] = [];
    for (const token of dow.split(",")) {
      const nth = /^([0-7])#([1-5])$/.exec(token);
      const range = /^([0-7])-([0-7])$/.exec(token);
      if (nth) out.push(`${mod(+nth[1] + delta, 7)}#${nth[2]}`);
      else if (range) for (let d = +range[1]; d <= +range[2]; d++) out.push(String(mod(d + delta, 7)));
      else if (/^[0-7]$/.test(token)) out.push(String(mod(+token + delta, 7)));
      else return null;
    }
    const days = [...new Set(out)].sort((a, b) => parseInt(a) - parseInt(b));
    return [m, h, "*", "*", days.join(",")].join(" ");
  }
  if (dow !== "*") return null;
  const step = /^(\*|(\d+)(?:-31)?)\/(\d+)$/.exec(dom);
  if (step) {
    const n = +step[3];
    const start = step[2] ? +step[2] : 1;
    const next = mod(start - 1 + delta, n) + 1;
    return [m, h, `${next}-31/${n}`, "*", "*"].join(" ");
  }
  if (/^\d+(,\d+)*$/.test(dom)) {
    const days = dom.split(",").map(d => +d + delta);
    return days.every(d => d >= 1 && d <= 28) ? [m, h, days.join(","), "*", "*"].join(" ") : null;
  }
  return null;
}

/** The cron at another time of day; null unless its minute and hour are single numbers. */
export function cronSetTime(cron: string, hour: number, minute: number): string | null {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5 || !/^\d+$/.test(f[0]) || !/^\d+$/.test(f[1])) return null;
  return [String(minute), String(hour), f[2], f[3], f[4]].join(" ");
}

/**
 * The thread list's section order after moving one project among those shown: `shown` is their
 * order on screen, `before` the project it now goes before (null: last). The other entries (pins,
 * hidden projects, threads) keep their places; the shown projects take the first slot one held.
 */
export function moveProject(order: readonly string[], shown: readonly string[], moved: string, before: string | null): string[] {
  const next = shown.filter(id => id !== moved);
  const at = before === null ? next.length : next.indexOf(before);
  next.splice(at < 0 ? next.length : at, 0, moved);
  const keys = next.map(id => `project:${id}`);
  const mine = new Set(keys);
  const first = order.findIndex(k => mine.has(k));
  const rest = order.filter(k => !mine.has(k));
  const slot = first >= 0 ? order.slice(0, first).filter(k => !mine.has(k)).length : rest.includes("threads") ? rest.indexOf("threads") : rest.length;
  return [...rest.slice(0, slot), ...keys, ...rest.slice(slot)];
}

/** The values one cron field allows, within [lo, hi]; null for a form this reader does not know. */
function cronField(field: string, lo: number, hi: number): Set<number> | null {
  const out = new Set<number>();
  for (const part of field.split(",")) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!m) return null;
    const from = m[1] === "*" ? lo : +m[2];
    const to = m[1] === "*" ? hi : m[3] !== undefined ? +m[3] : m[4] ? hi : from;
    const step = m[4] ? +m[4] : 1;
    if (from < lo || to > hi || step < 1) return null;
    for (let v = from; v <= to; v += step) out.add(v);
  }
  return out;
}

/**
 * The runs of a five-field cron between `from` and `to` (epoch ms), in local time: numbers, lists,
 * ranges, steps, and "weekday#n" (the nth such weekday of the month). When both day of month and day
 * of week are restricted, either matches, as cron has it. Null for a form it does not read.
 */
/**
 * A day's runs of one automation, for the calendar: a frequent one (more than `max` runs that day)
 * folds into its first run with the gap between runs, so every-5-minutes does not fill the day.
 */
export function foldRepeats(runs: readonly number[], dayOf: (at: number) => string, max = 4): { at: number; every?: number }[] {
  const byDay = new Map<string, number[]>();
  for (const at of runs) byDay.set(dayOf(at), [...(byDay.get(dayOf(at)) ?? []), at]);
  return [...byDay.values()].flatMap(day => {
    if (day.length <= max) return day.map(at => ({ at }));
    const gaps = day.slice(1).map((at, i) => at - day[i]);
    return [{ at: day[0], every: Math.min(...gaps) }];
  });
}

export function cronOccurrences(cron: string, from: number, to: number): number[] | null {
  const f = cron.trim().split(/\s+/);
  if (f.length !== 5) return null;
  const minutes = cronField(f[0], 0, 59);
  const hours = cronField(f[1], 0, 23);
  const doms = cronField(f[2], 1, 31);
  const months = cronField(f[3], 1, 12);
  const nth: { day: number; n: number }[] = [];
  const plain = f[4]
    .split(",")
    .filter(t => {
      const m = /^([0-7])#([1-5])$/.exec(t);
      if (m) nth.push({ day: +m[1] % 7, n: +m[2] });
      return !m;
    })
    .join(",");
  const dows = plain ? cronField(plain, 0, 7) : new Set<number>();
  if (!minutes || !hours || !doms || !months || !dows) return null;
  if (dows.has(7)) dows.add(0);
  const domAny = f[2] === "*";
  const dowAny = f[4] === "*";
  const out: number[] = [];
  const day = new Date(from);
  day.setHours(0, 0, 0, 0);
  for (; day.getTime() <= to; day.setDate(day.getDate() + 1)) {
    if (!months.has(day.getMonth() + 1)) continue;
    const domHit = doms.has(day.getDate());
    const dowHit = dows.has(day.getDay()) || nth.some(x => x.day === day.getDay() && Math.ceil(day.getDate() / 7) === x.n);
    const hit = domAny && dowAny ? true : domAny ? dowHit : dowAny ? domHit : domHit || dowHit;
    if (!hit) continue;
    for (const h of [...hours].sort((a, b) => a - b)) {
      for (const m of [...minutes].sort((a, b) => a - b)) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m).getTime();
        if (at >= from && at <= to) out.push(at);
      }
    }
  }
  return out;
}

export interface ThreadPlanRun {
  automation: Automation;
  at: number;
  /** A recurring run's rhythm when it is not every day: "weekly", "every Mon, Thu". */
  rhythm?: string;
}

export interface ThreadPlan {
  /** Automations that run every day, by their time of day: shown once, not on each day. */
  daily: { automation: Automation; at: number; every?: number }[];
  /** The other runs from now to the horizon by day (a later next run when none falls inside). */
  days: { day: number; runs: ThreadPlanRun[] }[];
  paused: Automation[];
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function cronFields(a: Automation): string[] | null {
  const cron = a.trigger?.triggerType === "schedule" ? a.trigger.cron : undefined;
  const f = cron?.trim().split(/\s+/);
  return f && f.length === 5 ? f : null;
}

/** "weekly" for a one-weekday cron ("0 12 * * 1"), "every Mon, Thu" for several; otherwise none. */
export function cronRhythm(a: Automation): string | undefined {
  const f = cronFields(a);
  if (!f || f[2] !== "*" || f[3] !== "*" || !/^[0-7](,[0-7])*$/.test(f[4])) return undefined;
  const days = [...new Set(f[4].split(",").map(d => +d % 7))].sort((x, y) => ((x + 6) % 7) - ((y + 6) % 7));
  // The day heading above already names the day: one weekday is just "weekly".
  return days.length === 1 ? "weekly" : `every ${days.map(d => WEEKDAYS[d]).join(", ")}`;
}

/**
 * The open thread's automations ahead: the daily ones once, each other run under its day for the
 * coming week, paused ones last. A run beyond the week (monthly, a far snooze) shows at its date.
 */
export function threadPlan(own: readonly Automation[], now: number, horizonDays = 7): ThreadPlan {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  end.setDate(end.getDate() + horizonDays);
  const plan: ThreadPlan = { daily: [], days: [], paused: [] };
  const byDay = new Map<number, ThreadPlanRun[]>();
  const put = (run: ThreadPlanRun) => {
    const d = new Date(run.at);
    d.setHours(0, 0, 0, 0);
    const list = byDay.get(d.getTime()) ?? [];
    list.push(run);
    byDay.set(d.getTime(), list);
  };
  for (const a of own) {
    if (a.enabled === false) {
      plan.paused.push(a);
      continue;
    }
    const f = cronFields(a);
    if (f && f[2] === "*" && f[3] === "*" && f[4] === "*") {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      const near = cronOccurrences(f.join(" "), start.getTime(), start.getTime() + 2 * 86_400_000) ?? [];
      const first = a.nextRunAt ?? near.find(t => t >= now);
      if (first == null) continue;
      const sameDay = near.filter(t => new Date(t).toDateString() === new Date(first).toDateString());
      plan.daily.push({ automation: a, at: first, every: sameDay.length > 1 ? sameDay[1] - sameDay[0] : undefined });
      continue;
    }
    const runs = f ? (cronOccurrences(f.join(" "), now, end.getTime() - 1) ?? []) : [];
    const rhythm = cronRhythm(a);
    if (runs.length) runs.forEach(at => put({ automation: a, at, rhythm }));
    else if (a.nextRunAt != null && a.nextRunAt >= now) put({ automation: a, at: a.nextRunAt, rhythm });
  }
  const timeOfDay = (t: number) => {
    const d = new Date(t);
    return d.getHours() * 60 + d.getMinutes();
  };
  plan.daily.sort((x, y) => timeOfDay(x.at) - timeOfDay(y.at));
  plan.days = [...byDay.entries()].sort(([x], [y]) => x - y).map(([day, runs]) => ({ day, runs: runs.sort((x, y) => x.at - y.at) }));
  return plan;
}
