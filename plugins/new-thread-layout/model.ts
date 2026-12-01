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
  isArchived: boolean;
  archivedAt: number | null;
  isHidden: boolean;
  updatedAt: number;
  /** When the thread last had something worth reading (a message, a finished turn). */
  latestAttentionAt?: number;
  /** Live background work in the thread (bb's sidebar activity counts). */
  activity?: { workflows: number; backgroundAgents: number; backgroundCommands: number };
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
   */
  background: boolean;
  /** Child threads under this root. */
  children: number;
  /** Descendant threads where an agent is working right now. */
  childrenRunning: number;
  /** Working only through descendants: the thread's own agent is idle. */
  childOnly: boolean;
  /** Next run of an automation bound to this thread, epoch ms. */
  nextRunAt: number | null;
  automationNames: string[];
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
  done: BoardRow[];
}

/** How far back "Last week" reaches. */
export const DONE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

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

/** Automation thread binding: the target thread, else the latest run thread of a per-run automation. */
export function boundThreadId(a: Automation): string | null {
  return a.execution?.targetThreadId ?? a.lastRunThreadId ?? null;
}

/**
 * The existing thread an automation writes into: its target thread, or the thread a script
 * automation works through. Such a thread belongs to the schedule: it shows only there (unless
 * pinned). A one-off automation holds it only until its run (still pending: enabled, a next run,
 * not run yet); after that it is an ordinary thread again. The fresh thread of a per-run agent
 * automation is a thread like any other.
 */
export function residentThreadId(a: Automation): string | null {
  if (a.trigger?.triggerType === "once" && (a.enabled === false || a.nextRunAt == null || a.lastRunAt != null)) return null;
  return a.execution?.targetThreadId ?? (a.execution?.mode === "script" ? a.lastRunThreadId ?? null : null);
}

/** Every existing thread some automation writes into (see residentThreadId). */
export function residentThreadIds(automations: readonly Automation[]): string[] {
  return [...new Set(automations.map(residentThreadId).filter((id): id is string => !!id))];
}

/**
 * Resident threads the author has taken back: they wrote there after the automation's last run, so
 * the thread is theirs again and stays in the ordinary lists until the next run writes into it.
 * `authorTurns` holds the author's latest own turn per thread.
 */
export function takenOver(automations: readonly Automation[], authorTurns: ReadonlyMap<string, number | null> | undefined): Set<string> {
  const taken = new Set<string>();
  if (!authorTurns) return taken;
  const lastRun = new Map<string, number>();
  for (const a of automations) {
    const id = residentThreadId(a);
    if (id) lastRun.set(id, Math.max(lastRun.get(id) ?? -Infinity, a.lastRunAt ?? -Infinity));
  }
  for (const [id, run] of lastRun) {
    const turn = authorTurns.get(id);
    if (turn != null && turn > run) taken.add(id);
  }
  return taken;
}

/**
 * Schedule lines whose thread has news (unread) or is at work go first, newest activity first, so a
 * finished run's report waits on top until it is read instead of sinking to its next run date. The
 * rest keep their order: upcoming runs by time, then paused ones. A thread the author has taken
 * back shows its news in the lists, not here.
 */
function newsFirst(input: ScheduledRow[], taken: ReadonlySet<string>): ScheduledRow[] {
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
  const bound = new Map<string, { names: string[]; nextRunAt: number | null }>();
  for (const a of automations) {
    const id = boundThreadId(a);
    if (!a.enabled || !id) continue;
    const entry = bound.get(id) ?? { names: [], nextRunAt: null };
    entry.names.push(a.name);
    const next = a.nextRunAt ?? null;
    if (next !== null && (entry.nextRunAt === null || next < entry.nextRunAt)) entry.nextRunAt = next;
    bound.set(id, entry);
  }
  const runningBelow = (t: BoardThread, seen: Set<string> = new Set()): number => {
    if (seen.has(t.id)) return 0;
    seen.add(t.id);
    return (kids.get(t.id) ?? []).reduce((n, k) => n + (selfWorking(k) ? 1 : 0) + runningBelow(k, seen), 0);
  };
  const row = (thread: BoardThread): BoardRow => {
    const b = bound.get(thread.id);
    const status = statusOf(thread);
    const working = status.working || (!thread.isArchived && runningTree(thread));
    return {
      thread,
      ...status,
      working,
      background: !working && backgroundOnly(thread),
      children: children.get(thread.id) ?? 0,
      childrenRunning: thread.isArchived ? 0 : runningBelow(thread),
      childOnly: working && !status.working && !selfWorking(thread),
      nextRunAt: b?.nextRunAt ?? null,
      automationNames: b?.names ?? [],
    };
  };
  const roots = mine.filter(t => t.parentThreadId === null);
  const byId = new Map(mine.map(t => [t.id, t] as const));

  // A pinned child thread is pinned too: the author chose to keep an eye on it themselves.
  // In pin order, the latest pin last (nearest the composer).
  const pinned = mine
    .filter(t => t.isPinned && !t.isArchived)
    .sort((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0))
    .map(row);

  // A recurring automation's own thread lives under Scheduled only, its running and unread state
  // shown on that line; pinning it, or writing in it after its last run, brings it back into the
  // lists. Other bound threads (a one-off run) are listed like any thread, with the next run as the
  // clock in the left slot.
  const taken = takenOver(automations, authorTurns);
  const resident = new Set(residentThreadIds(automations).filter(id => !taken.has(id)));
  const open = roots
    .filter(t => !t.isArchived && !t.isPinned && !resident.has(t.id))
    .map(row)
    .sort((a, b) => Number(b.attention) - Number(a.attention) || b.thread.updatedAt - a.thread.updatedAt);
  const running = open.filter(r => r.working);
  const inProgress = open.filter(r => !r.working);

  // Upcoming runs by time, then paused automations so they can be resumed from here.
  const upcoming = automations
    .filter(a => a.enabled !== false && a.nextRunAt != null && a.nextRunAt >= now)
    .sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0));
  const off = automations.filter(paused).sort((a, b) => a.name.localeCompare(b.name));
  const scheduled = newsFirst([...upcoming, ...off].map(a => ({ automation: a, thread: byId.get(boundThreadId(a) ?? "") ?? null })), taken);

  const done = roots
    .filter(t => t.isArchived && t.archivedAt !== null && t.archivedAt >= now - DONE_WINDOW_MS)
    .sort((a, b) => (b.archivedAt ?? 0) - (a.archivedAt ?? 0))
    .map(row);

  return { pinned, running, inProgress, scheduled, done };
}

export interface Overview {
  /** Pinned threads across the projects and home, in pin order: the author's own focus. */
  pinned: BoardRow[];
  /** Threads from the projects that wait for the author: unread, or an agent asking. */
  needsYou: BoardRow[];
  /** Threads from the projects where an agent works (in the thread or below it). */
  running: BoardRow[];
  /** Other unarchived threads from the projects with activity in the last two hours: where to pick up. */
  recent: BoardRow[];
  /** Upcoming runs across every project, soonest first; paused ones only from home's own project. */
  scheduled: ScheduledRow[];
  /** Threads archived within the last week across the projects and home, newest first. */
  done: BoardRow[];
}

/**
 * The home screen's overview: what is going on across the given projects right now, plus every
 * project's next runs. Quiet idle threads stay in their projects.
 */
/** How far back "Continue" on the home screen reaches. */
export const CONTINUE_WINDOW_MS = 2 * 60 * 60 * 1000;

export function buildOverview(
  threads: readonly BoardThread[],
  automations: readonly Automation[],
  projectIds: readonly string[],
  homeProjectId: string | null,
  now: number,
  authorTurns?: ReadonlyMap<string, number | null>,
): Overview {
  const needsYou: BoardRow[] = [];
  const running: BoardRow[] = [];
  const recentRows: BoardRow[] = [];
  const lastActive = (r: BoardRow) => r.thread.latestAttentionAt || r.thread.updatedAt;
  const pinned: BoardRow[] = [];
  for (const id of [...projectIds, ...(homeProjectId ? [homeProjectId] : [])]) {
    // With the project's automations, so rows know their next run (the clock in the left slot).
    const b = buildBoard(threads, automations.filter(a => a.projectId === id), id, now, authorTurns);
    pinned.push(...b.pinned);
    // Pinned threads have their own group and show their state in their row; home's own threads
    // have theirs below.
    if (id === homeProjectId) continue;
    for (const r of [...b.running, ...b.inProgress]) {
      if (r.working) running.push(r);
      // Waiting on a background command: not yours yet, even if the last reply is unread.
      else if (r.background) recentRows.push(r);
      else if (r.attention || r.thread.isUnread) needsYou.push(r);
      else if (lastActive(r) >= now - CONTINUE_WINDOW_MS) recentRows.push(r);
    }
  }
  const recent = (a: BoardRow, b: BoardRow) => lastActive(b) - lastActive(a);
  needsYou.sort((a, b) => Number(b.attention) - Number(a.attention) || recent(a, b));
  running.sort(recent);
  recentRows.sort(recent);
  const byId = new Map(threads.map(t => [t.id, t] as const));
  // The given projects plus home's own.
  const shown = new Set([...projectIds, ...(homeProjectId ? [homeProjectId] : [])]);
  const upcoming = automations
    .filter(a => shown.has(a.projectId))
    .filter(a => a.enabled !== false && a.nextRunAt != null && a.nextRunAt >= now)
    .sort((a, b) => (a.nextRunAt ?? 0) - (b.nextRunAt ?? 0));
  const off = automations.filter(a => paused(a) && a.projectId === homeProjectId);
  const scheduled = newsFirst([...upcoming, ...off].map(a => ({ automation: a, thread: byId.get(boundThreadId(a) ?? "") ?? null })), takenOver(automations, authorTurns));
  const done = [...projectIds, ...(homeProjectId ? [homeProjectId] : [])]
    .flatMap(id => buildBoard(threads, automations.filter(a => a.projectId === id), id, now, authorTurns).done)
    .sort((a, b) => (b.thread.archivedAt ?? 0) - (a.thread.archivedAt ?? 0));
  pinned.sort((a, b) => (a.thread.pinnedAt ?? 0) - (b.thread.pinnedAt ?? 0));
  return { pinned, needsYou, running, recent: recentRows, scheduled, done };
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
