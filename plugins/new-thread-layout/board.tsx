import { createPortal } from "react-dom";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ThreadTitle,
  experimental_Icon as Icon,
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders,
  experimental_ThreadStatusGlyph as StatusGlyph,
  experimental_useRpcMutation,
  experimental_useThreadActions,
  experimental_useAppPanel,
  experimental_useCheckoutState,
  experimental_usePanelTabs,
  experimental_useRpcQuery,
  experimental_useSidebarThreads,
  useBbNavigate,
  useComposer,
  useSdk,
  useSidebarThreadDraft,
  useSidebarThreadRowStatus,
  type PluginHomepageSectionProps,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { automationActionsContract, automationsContract, threadListWriteContract, type Automation } from "./contracts";
import { formatNextRun, formatNextRunShort, formatRunDay, formatStamp, formatTime, readDraft } from "./format";
import { buildBoard, buildOverview, cronShiftDays, dayDelta, placeProject, residentThreadIds, scheduleDays, WORKING, type BoardRow, type BoardThread, type ScheduleDay, type ScheduledRow } from "./model";
import { useAuthorTurns, usePreviews, type Preview } from "./previews";
import { DragGhost, DropToast, pressToDrag, showToast, useDrag, useDropHandler, type Drop, type DragItem } from "./dnd";
import { AUTOMATIONS_CHANGED, atLocal, isoDay, openReschedule, openSnooze, useCreateSnooze, useReschedule } from "./snooze";
import { frameOf, useChromeRowPlacement, useComposeTopBar } from "./crumb";
import { attachSwipeBack } from "./swipe";
import { rememberOrigin } from "./origin";
import { PinToggle, ThreadRowActions, actionTarget, useProjectArrangement, useRowActionKeys } from "./actions";
import { hiddenProjects, projectTabs } from "./projects";


function previewText(p: Preview | null | undefined): string {
  if (!p) return "";
  if (p.kind === "user") return `You: ${p.text}`;
  return p.text;
}

type Open = (thread: PluginSidebarThread) => void;

/** Newest activity first: a working thread keeps itself near the top, a finished one stays there until read and newer work comes in. */
function byRecency(rows: readonly BoardRow[]): BoardRow[] {
  const at = (r: BoardRow) => Math.max(r.thread.updatedAt, r.thread.latestAttentionAt ?? 0);
  return [...rows].sort((a, b) => at(b) - at(a));
}

/**
 * Read automations again: right after this plugin's own writes (a snooze), when the window regains
 * focus and once a minute, for changes made elsewhere (agents, the CLI). The RPC queries do not poll,
 * and the automations plugin's realtime channel does not reach other plugins.
 */
function useAutomationsRefresh(...refetches: (() => Promise<unknown>)[]) {
  const ref = useRef(refetches);
  ref.current = refetches;
  const again = useCallback(() => {
    for (const r of ref.current) void r();
  }, []);
  useEffect(() => {
    window.addEventListener(AUTOMATIONS_CHANGED, again);
    window.addEventListener("focus", again);
    const minute = setInterval(again, 60_000);
    return () => {
      window.removeEventListener(AUTOMATIONS_CHANGED, again);
      window.removeEventListener("focus", again);
      clearInterval(minute);
    };
  }, [again]);
}

function plainClick(e: React.MouseEvent): boolean {
  return !(e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0);
}

function Row({ row, preview, now, onOpen, actionKeys, project }: { row: BoardRow; preview: Preview | null | undefined; now: number; onOpen: Open; actionKeys: readonly string[]; project?: string }) {
  const t = row.thread as PluginSidebarThread;
  const rowStatus = useSidebarThreadRowStatus(t.id);
  const { hasUnsubmittedDraft } = useSidebarThreadDraft(t.id);
  const hasStatus = t.isArchived || t.indicator !== "none" || !!rowStatus || hasUnsubmittedDraft;
  // Left slot priority: bb's status, then a pinned row's pin, then the clock of an upcoming run.
  const nextRun = !t.isArchived && !t.isPinned ? formatNextRun(row.nextRunAt, now) : null;
  // Like a messenger: an unsent draft takes the second line, "Draft:" in red.
  const draft = hasUnsubmittedDraft && !t.isArchived ? readDraft(t.projectId, t.id) : null;
  const second = previewText(preview);
  // Only live children are worth a word; idle ones are a click away in the thread.
  // An automation's thread the author wrote in, now quiet: when it goes back to the schedule.
  const meta = row.childrenRunning
    ? `${row.childrenRunning} child thread${row.childrenRunning === 1 ? "" : "s"} running`
    : row.returnsAt
      ? `Back to Scheduled at ${formatTime(row.returnsAt)}`
      : "";
  return (
    <ThreadRowActions thread={t} keys={actionKeys}>
    <a
      className="ph-row"
      href={t.href}
      draggable={false}
      data-ph-thread-id={t.id}
      onPointerDown={t.isArchived ? undefined : e => pressToDrag(e, { kind: "thread", threadId: t.id, projectId: t.projectId, pinned: t.isPinned, label: t.displayTitle })}
      data-ph-working={(row.working && !t.isArchived) || undefined}
      data-ph-pinned={(t.isPinned && !t.isArchived) || undefined}
      data-ph-background={row.background || undefined}
      data-ph-loud={(!t.isArchived && (row.working || row.attention || (t.isUnread && !row.background))) || undefined}
      onClick={e => {
        if (!plainClick(e)) return;
        e.preventDefault();
        onOpen(t);
      }}
    >
      <span className="ph-glyph" data-ph-status={hasStatus || !!nextRun || row.childOnly || row.background || undefined}>
        <span className="ph-glyph-status">
          {row.childOnly && !row.attention ? (
            // Only a child thread works, the thread itself is idle: bb's child-thread icon shining
            // in place of its loader, as in the sidebar.
            <Icon name="ChildThread" className="ph-child-icon animate-shine-icon" aria-label="Child thread working; this thread is idle" />
          ) : row.background ? (
            // bb's own glyph for a background command: the reply is in, something external still runs.
            <StatusGlyph indicator="background-command" rowStatus={rowStatus} hideIdleDraftLabel />
          ) : hasStatus || !nextRun ? (
            <StatusGlyph indicator={t.indicator} rowStatus={rowStatus} archived={t.isArchived} hideIdleDraftLabel />
          ) : (
            // Lowest-priority status: an automation will run in this thread next.
            <span className="ph-next-run" title={`Next run ${nextRun}${row.automationNames.length ? ` · ${row.automationNames.join(", ")}` : ""}`}>
              <Icon name="Clock" className="ph-clock" aria-hidden />
            </span>
          )}
        </span>
        {!t.isArchived ? <PinToggle thread={t} /> : null}
      </span>
      <span className="ph-main">
        <span className="ph-title">
          <span className="ph-title-text">
            {project ? <span className="ph-row-project">{project} · </span> : null}
            <ThreadTitle threadId={t.id} />
          </span>
          {meta ? <span className="ph-meta">{meta}</span> : null}
          {/* Archived rows sit under a day heading, so they show the time they were archived. */}
          <span className="ph-stamp" title={t.isArchived ? "Archived" : undefined}>
            {t.isArchived && t.archivedAt ? formatTime(t.archivedAt) : formatStamp(t.latestAttentionAt || t.updatedAt, now)}
          </span>
        </span>
        {draft ? (
          <span className="ph-second ph-second-draft">
            <span className="ph-draft-label">Draft:</span> {draft}
          </span>
        ) : second ? (
          <span className="ph-second" data-ph-kind={preview?.kind}>
            {/* The agent speaking (its reply or its thought), in its provider's mark, monochrome. */}
            {preview?.kind === "agent" || preview?.kind === "thinking" ? (
              <AgentMark providerId={t.providerId} />
            ) : null}
            {second}
          </span>
        ) : null}
      </span>
    </a>
    </ThreadRowActions>
  );
}

/**
 * Open an automation in the bundled Automations plugin. BbNavigate only reaches
 * this plugin's own panels, so this pushes the app route BB's router listens to.
 */
function openAutomation(projectId: string, automationId: string): void {
  const path = `/plugins/automations/automations/${encodeURIComponent(projectId)}/${encodeURIComponent(automationId)}`;
  window.history.pushState(window.history.state, "", path);
  window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
}

interface AutomationActions {
  pause(a: Automation): Promise<void>;
  resume(a: Automation): Promise<void>;
  pending: ReadonlySet<string>;
}

function useAutomationActions(refetch: () => Promise<void>): AutomationActions {
  const pause = experimental_useRpcMutation({ pluginId: "automations", contract: automationActionsContract, method: "automations_pause" });
  const resume = experimental_useRpcMutation({ pluginId: "automations", contract: automationActionsContract, method: "automations_resume" });
  const pending = new Set([...pause.pendingInputs, ...resume.pendingInputs].map(i => i.automationId));
  const call = (m: typeof pause) => async (a: Automation) => {
    try {
      await m.mutate({ projectId: a.projectId, automationId: a.id });
    } finally {
      await refetch();
    }
  };
  return { pause: call(pause), resume: call(resume), pending };
}

function stopEvent(e: React.SyntheticEvent) {
  e.preventDefault();
  e.stopPropagation();
}

function ActionButton({ icon, label, disabled, onClick }: { icon: string; label: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      className="ph-action"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={e => {
        stopEvent(e);
        onClick();
      }}
    >
      <Icon name={icon} className="ph-action-icon" aria-hidden />
    </button>
  );
}

/** The bound thread's read/unread and pin/unpin, among the line's hover actions: pinning brings it into attention. */
const SCHEDULE_THREAD_ACTIONS = ["bb--core/read", "bb--core/pin"] as const;
function ScheduleThreadActions({ thread }: { thread: PluginSidebarThread }) {
  const entries = experimental_useThreadActions(actionTarget(thread), { keys: SCHEDULE_THREAD_ACTIONS });
  return (
    <>
      {entries
        .filter(e => !e.action.choices)
        .map(e => (
          <ActionButton key={e.key} icon={e.action.icon} label={e.action.label} disabled={e.action.disabled} onClick={() => void e.action.run()} />
        ))}
    </>
  );
}

/** The thread's agent provider mark (Anthropic, OpenAI, …), drawn monochrome before its words. */
function AgentMark({ providerId }: { providerId: string }) {
  const { providers } = experimental_useProviders();
  const provider = providers.find(p => p.id === providerId) ?? { id: providerId };
  return (
    <span className="ph-agent-mark" title={"displayName" in provider ? String(provider.displayName) : providerId}>
      <ProviderIcon providerKind="agent" provider={provider} className="ph-agent-mark-icon" aria-hidden />
    </span>
  );
}

/** One automation as a single line: name, the thread it runs in, and the next run; actions on hover. */
function AutomationLine({ row, now, onOpen, actions, project, dayShown }: { row: ScheduledRow; now: number; onOpen: Open; actions: AutomationActions; project?: string; dayShown?: boolean }) {
  const a = row.automation;
  const paused = a.enabled === false;
  const running = a.lastRunStatus === "running";
  // Under a day heading the line needs only the time; under New, when its last run came in; under Paused, none.
  const when = !dayShown
    ? a.lastRunAt != null
      ? formatStamp(a.lastRunAt, now)
      : null
    : paused || a.nextRunAt == null || a.nextRunAt < now
      ? null
      : formatTime(a.nextRunAt);
  const t = row.thread as PluginSidebarThread | null;
  const where = t ? t.displayTitle : "new thread";
  // Quiet unless its thread has something unread; then bb's own unread dot replaces the clock.
  // Several automations can share a thread; only the line that carries its news lights up.
  const unread = !!row.news && !!t?.isUnread;
  const busy = actions.pending.has(a.id);
  // The schedule line is where its thread's work shows: bb's loader while a run or the thread's
  // agent works, ahead of the unread dot.
  const working = running || (!!row.news && !!t && WORKING.has(t.runtimeStatus));
  // An upcoming run that is not running moves: dragged to another day, or its time clicked.
  const movable = !paused && !running && a.nextRunAt != null && a.nextRunAt >= now;
  // Calendar-like: the time on the left, no automation icon; bb's loader or unread dot after the name.
  // Pin and the rest are hover actions on the right.
  const body = (
    <>
      {movable && when ? (
        <button
          type="button"
          className="ph-auto-when ph-auto-when-edit"
          title="Change the time"
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            openReschedule(a);
          }}
        >
          {when}
        </button>
      ) : (
        <span className="ph-auto-when">{when}</span>
      )}
      <span className="ph-auto-text">
        <span className="ph-auto-name">
          <span className="ph-auto-name-text">{a.name}</span>
          {/* bb's loader or unread dot right after the name while the line carries news. */}
          {working ? (
            <span className="ph-auto-state"><StatusGlyph indicator="runtime" /></span>
          ) : unread ? (
            <span className="ph-auto-state"><StatusGlyph indicator={t!.indicator === "unread-error" ? "unread-error" : "unread-success"} /></span>
          ) : null}
        </span>
        {/* At home the project leads the second line, before the thread the run writes into. */}
        {/* The thread is left out when the name already starts with it ("<thread>: snooze"). */}
        {project || !a.name.startsWith(where) ? (
          <span className="ph-auto-where">
            {[project, !a.name.startsWith(where) ? where : null].filter(Boolean).join(" · ")}
          </span>
        ) : null}
      </span>
    </>
  );
  const title = `${a.name} · runs in ${t ? t.displayTitle : "a new thread"}`;
  return (
    <div
      className="ph-row-wrap"
      data-ph-movable={movable || undefined}
      onPointerDown={movable ? e => pressToDrag(e, { kind: "line", automation: a, label: a.name }) : undefined}
    >
      {t ? (
        <a
          className="ph-row ph-auto-row"
          draggable={false}
          data-ph-unread={unread || working || undefined}
          href={t.href}
          title={title}
          onClick={e => {
            if (!plainClick(e)) return;
            e.preventDefault();
            onOpen(t);
          }}
        >
          {body}
        </a>
      ) : (
        <div className="ph-row ph-auto-row" title={title}>{body}</div>
      )}
      <span className="ph-actions">
        {t ? <ScheduleThreadActions thread={t} /> : null}
        {paused ? (
          <ActionButton icon="Play" label="Resume" disabled={busy} onClick={() => void actions.resume(a)} />
        ) : (
          <ActionButton icon="Pause" label="Pause" disabled={busy} onClick={() => void actions.pause(a)} />
        )}
        <ActionButton icon="Settings" label="Open automation" onClick={() => openAutomation(a.projectId, a.id)} />
      </span>
    </div>
  );
}

/** The schedule's earlier home, a side-panel tab: closed if bb restored one (see useCloseOldScheduleTab). */
const OLD_SCHEDULE_TAB_ID = "schedule";
const PLUGIN_ID = "new-thread-layout";

// Lucide messages-square.
const THREADS_ICON = (
  <>
    <path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z" />
    <path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" />
  </>
);
// Lucide calendar-clock.
const SCHEDULE_ICON = (
  <>
    <path d="M21 7.5V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h3.5" />
    <path d="M16 2v4M8 2v4M3 10h5" />
    <path d="M17.5 17.5 16 16.3V14" />
    <circle cx="16" cy="16" r="6" />
  </>
);

function EmptyNote({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <div className="ph-tab-empty">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {icon}
      </svg>
      {text}
    </div>
  );
}

/**
 * Open bb's own list of archived threads (Settings › Archived threads), filtered to the project in
 * view. The page keeps its project filter in component state only, so after the route change its
 * project picker is opened and the project chosen in it, as a click would.
 */
function openArchived(projectName: string | null): void {
  window.history.pushState(window.history.state, "", "/settings/archived");
  window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  if (!projectName) return;
  const until = Date.now() + 5000;
  const pickProject = () => {
    // The archive page's own picker, beside its search box; the composer's picker looks the same.
    const search = document.querySelector("input[aria-label='Search archived threads']");
    let scope: Element | null = search;
    while (scope && !scope.querySelector("button[aria-label^='Project:']")) scope = scope.parentElement;
    const picker = scope?.querySelector<HTMLButtonElement>("button[aria-label^='Project:']");
    if (!picker) {
      if (Date.now() < until) setTimeout(pickProject, 50);
      return;
    }
    picker.click();
    const pickOption = () => {
      const option = Array.from(document.querySelectorAll<HTMLElement>("[role=option]")).find(o => o.textContent?.trim() === projectName);
      if (option) option.click();
      else if (Date.now() < until) setTimeout(pickOption, 25);
    };
    pickOption();
  };
  pickProject();
}

/** bb's left sidebar toggle (⌘\ / Ctrl+\): `aria-expanded` says whether the sidebar is open. */
function sidebarToggle(): Element | undefined {
  return Array.from(document.querySelectorAll("button[aria-keyshortcuts]")).find(b => /^(Meta|Control)\+\\$/.test(b.getAttribute("aria-keyshortcuts") ?? ""));
}


/** The author's own latest turn in each thread an automation writes into (see takenOver). */
function useResidentAuthorTurns(threads: readonly BoardThread[], automations: readonly Automation[]) {
  const sdk = useSdk();
  const targets = useMemo(() => {
    const ids = new Set(residentThreadIds(automations));
    return threads.filter(t => ids.has(t.id) && !t.isArchived).map(t => ({ id: t.id, updatedAt: t.updatedAt }));
  }, [threads, automations]);
  return useAuthorTurns(sdk.threads, targets);
}

/**
 * Where a drop on this day lands, shown at the top of the day while the pointer is over it: a
 * thread at 9:00 (a snooze), a one-off at its own time, a recurring line with its time "every …".
 * A time already past there says the dialog will ask for one.
 */
function DropPreview({ day, item, now }: { day: string; item: Exclude<DragItem, { kind: "project" }>; now: number }) {
  let time: string;
  let what: string;
  if (item.kind === "thread") {
    time = "09:00";
    what = `Snooze · ${item.label}`;
  } else {
    const d = new Date(item.automation.nextRunAt ?? now);
    time = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    what = item.automation.trigger?.triggerType === "schedule" ? `Every run moves · ${item.label}` : item.label;
  }
  const past = item.kind !== "line" || item.automation.trigger?.triggerType !== "schedule" ? atLocal(day, time) <= now : false;
  return (
    <div className="ph-row ph-auto-row ph-drop-preview">
      <span className="ph-auto-when">{past ? "—" : time.replace(/^0/, "")}</span>
      <span className="ph-auto-text">
        <span className="ph-auto-name"><span className="ph-auto-name-text">{past ? "Pick a time…" : what}</span></span>
      </span>
    </div>
  );
}

/** The schedule as all seven coming days from today, empty ones too (news first): the week stays in view, and each day is a drop target. */
function weekDays(scheduled: ScheduleDay[], rows: readonly ScheduledRow[], now: number): (ScheduleDay & { date?: string; dayOfMonth?: string })[] {
  const news = scheduled.filter(d => d.label === "New");
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const date = isoDay(d);
    const dayRows = rows.filter(r => !r.news && r.automation.enabled !== false && r.automation.nextRunAt != null && r.automation.nextRunAt >= now && isoDay(new Date(r.automation.nextRunAt)) === date);
    return { label: formatRunDay(d.getTime() + 12 * 60 * 60 * 1000, now), rows: dayRows, date, dayOfMonth: `${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })}` };
  });
  return [...news, ...week];
}

/**
 * Scheduled as a week: news first, then each day's runs, then paused automations. Follows the
 * composer's project; at home, every project's.
 */
function ScheduleList({ projectId }: { projectId: string | null }) {
  const sidebar = experimental_useSidebarThreads();
  const navigate = useBbNavigate();
  const now = useNow();
  const overview = experimental_useRpcQuery({ pluginId: "automations", contract: automationsContract, method: "automations_overview", input: null });
  useAutomationsRefresh(overview.refetch);
  const automations = useMemo(() => overview.data?.automations.map(e => e.automation) ?? [], [overview.data]);
  const actions = useAutomationActions(overview.refetch);
  const turns = useResidentAuthorTurns(sidebar.threads, automations);
  const personal = sidebar.projects.find(p => p.isPersonal) ?? null;
  const atHome = !projectId || projectId === personal?.id;
  const rows = useMemo(
    () =>
      atHome
        ? buildOverview(sidebar.threads, automations, sidebar.projects.filter(p => !p.isPersonal).map(p => p.id), personal?.id ?? null, now, turns).scheduled
        : buildBoard(sidebar.threads, automations.filter(a => a.projectId === projectId), projectId!, now, turns).scheduled,
    [atHome, sidebar.threads, sidebar.projects, automations, personal?.id, projectId, now, turns],
  );
  const names = useMemo(() => new Map(sidebar.projects.map(p => [p.id, p.name] as const)), [sidebar.projects]);
  const open: Open = t => {
    rememberOrigin(t.id, atHome ? "home" : "project");
    navigate.toThread(t.id);
  };
  const scheduled = scheduleDays(rows, now, formatRunDay);
  // Always the whole coming week, empty days as a single quiet line, so the days keep their places.
  // While something is dragged over the card, "Later…" stands in for the later runs as a target.
  const panelRef = useRef<HTMLDivElement>(null);
  const dragging = useDrag();
  const card = panelRef.current?.closest(".ph-schedule-card")?.getBoundingClientRect();
  const drag = dragging && dragging.item.kind !== "project" && card && dragging.x >= card.left && dragging.x <= card.right && dragging.y >= card.top && dragging.y <= card.bottom ? dragging : null;
  const week = weekDays(scheduled, rows, now);
  const days = drag ? week : [...week, ...scheduled.filter(d => d.later)];
  // The coming week shows; later runs and paused automations wait behind "Show N more".
  const [more, setMore] = useState(false);
  const hidden = days.filter(d => d.later).reduce((n, d) => n + d.rows.length, 0);
  const shownDays = more || drag ? days : days.filter(d => !d.later);
  if (!overview.data && !overview.error) return <div className="ph-schedule-panel"><p className="ph-empty">Loading…</p></div>;
  return (
    <div className="ph-schedule-panel" ref={panelRef}>
      {rows.length ? (
        (shownDays as (ScheduleDay & { date?: string; dayOfMonth?: string })[]).map(d => (
          <section key={d.label} className="ph-group ph-day-group" data-ph-drop={d.date ? `day:${d.date}` : undefined} data-ph-empty={!d.rows.length || undefined}>
            <h3 className="ph-day" data-ph-news={d.label === "New" || undefined}>
              {d.label}
              {d.dayOfMonth ? <span className="ph-day-date">{d.dayOfMonth}</span> : null}
              {d.date && !d.rows.length ? <span className="ph-day-nothing">free</span> : null}
            </h3>
            <div className="ph-rows">
              {drag && d.date && drag.over === `day:${d.date}` && drag.item.kind !== "project" ? <DropPreview day={d.date} item={drag.item} now={now} /> : null}
              {d.rows.map(r => (
                <AutomationLine
                  key={r.automation.id}
                  row={r}
                  now={now}
                  onOpen={open}
                  actions={actions}
                  project={atHome && r.automation.projectId !== personal?.id ? names.get(r.automation.projectId) : undefined}
                  dayShown={d.label !== "New"}
                />
              ))}
            </div>
          </section>
        ))
      ) : (
        <EmptyNote icon={SCHEDULE_ICON} text="Nothing is scheduled yet" />
      )}
      {drag ? (
        <div className="ph-day-group ph-later" data-ph-drop="later">
          Later…
        </div>
      ) : null}
      {hidden && !drag ? (
        <button type="button" className="ph-schedule-more" onClick={() => setMore(m => !m)}>
          {more ? "show less" : `show ${hidden} more`}
        </button>
      ) : null}
    </div>
  );
}

/** "+" at the end of home's project row: the projects hidden in the thread list, like its "More". */
function MoreProjects({ projects, onOpen, label }: { projects: { id: string; name: string; href: string }[]; onOpen: (id: string) => void; label?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
    };
  }, [open]);
  if (!projects.length) return null;
  return (
    <span className="ph-more" ref={ref}>
      {label ? (
        // The heading's project name: a click lists the other places to switch to.
        <button type="button" className="ph-heading-switch" aria-label="Switch project" title="Switch project" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {label}
          <Icon name="ChevronDown" className="ph-heading-chevron" aria-hidden />
        </button>
      ) : (
        <button type="button" className="ph-project-tab ph-more-button" aria-label="More projects" title="More projects" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <Icon name="Plus" className="ph-more-icon" aria-hidden />
        </button>
      )}
      {open ? (
        <span className="ph-more-menu" role="menu">
          {projects.map(p => (
            <a
              key={p.id}
              role="menuitem"
              className="ph-more-item"
              href={p.href}
              onClick={e => {
                if (!plainClick(e)) return;
                e.preventDefault();
                setOpen(false);
                onOpen(p.id);
              }}
            >
              {p.name}
            </a>
          ))}
        </span>
      ) : null}
    </span>
  );
}

/** A holder at the top of the sticky composer block of the given New thread frame. */
/**
 * At home the projects take the place of bb's "No project" picker in the row under the composer:
 * a holder right after that picker, which CSS hides while the holder is there. bb re-renders the
 * row freely, so the holder is put back whenever it falls out.
 */


/** A holder first in the New thread screen's column, above the composer, kept there as bb re-renders. */
function useHeadingHolder(frame: Element | null): HTMLElement | null {
  const [holder, setHolder] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!frame) return;
    const el = document.createElement("div");
    el.className = "ph-heading-holder";
    const place = () => {
      const home = frame.querySelector('[data-testid="root-compose-compact-home"]');
      if (home && home.firstElementChild !== el) home.prepend(el);
    };
    place();
    setHolder(el);
    const observer = new MutationObserver(place);
    observer.observe(frame, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      el.remove();
      setHolder(null);
    };
  }, [frame]);
  return holder;
}

function Group({ label, hint, count, countTone, action, drop, children }: { label: string; hint?: string; count: number; countTone?: "warn" | "bad"; action?: ReactNode; drop?: string; children: ReactNode }) {
  // An empty group still shows while a thread is dragged, as somewhere to drop it.
  const dragging = useDrag()?.item.kind === "thread";
  if (!count && !action && !(drop && dragging)) return null;
  return (
    <section className="ph-group" data-ph-drop={drop}>
      <h3 className="ph-group-title">
        {label}
        {hint ? <span className="ph-group-hint"> — {hint}</span> : null}
        {count ? <> <span className="ph-count" data-ph-tone={countTone}>{count}</span></> : null}
        {action}
      </h3>
      <div className="ph-rows">{children}</div>
    </section>
  );
}

/** The schedule used to be a side-panel tab; close one bb restored from then. */
function useCloseOldScheduleTab() {
  const panel = experimental_useAppPanel();
  const tabs = experimental_usePanelTabs();
  useEffect(() => {
    for (const t of tabs.tabs) {
      if (t.detail.kind === "plugin" && t.detail.pluginId === PLUGIN_ID && t.detail.tab.id === OLD_SCHEDULE_TAB_ID) panel.closeTab(t.key);
    }
  }, [tabs, panel]);
}

/** The page's grid: side columns this wide, this far from the main area's edges, from this top line. */
const SIDE_WIDTH = 260;
const SIDE_GAP = 24;
const CENTER_WIDTH = 760;
/** "← Home" over a project's widgets (app.css .ph-back). */
const BACK_HEIGHT = 32;
/** The heading's top: the top bar's row plus 16 px. */
const CONTENT_TOP = 64;

interface PanelBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  sidebarOpen: boolean;
  composerBottom: number | null;
  /** The composer's top when the page is not scrolled: where the side columns start. */
  composerTop: number;
}

/** The New thread screen's main area, measured while it moves (panels, sidebar, window). */
function usePanelBox(): PanelBox | null {
  const [box, setBox] = useState<PanelBox | null>(null);
  useEffect(() => {
    let frame = 0;
    let until = 0;
    const measure = () => {
      frame = 0;
      const r = document.querySelector('[data-panel-id="root-compose-main-panel"]')?.getBoundingClientRect();
      const composer = document.querySelector('[data-testid="root-compose-compact-composer"]')?.getBoundingClientRect();
      const heading = document.querySelector(".ph-heading-holder")?.getBoundingClientRect();
      const next: PanelBox | null =
        r && r.width
          ? {
              left: Math.round(r.left),
              right: Math.round(r.right),
              top: Math.round(r.top),
              bottom: Math.round(window.innerHeight - r.bottom),
              width: Math.round(r.width),
              sidebarOpen: sidebarToggle()?.getAttribute("aria-expanded") === "true",
              composerBottom: composer && composer.height ? Math.round(composer.bottom) : null,
              // Measured from the heading, so scrolling the center does not move the sides.
              composerTop: Math.round(r.top) + CONTENT_TOP + (composer && heading?.height ? Math.round(composer.top - heading.top) : 0),
            }
          : null;
      setBox(prev => (prev && next && (Object.keys(next) as (keyof PanelBox)[]).every(k => prev[k] === next[k]) ? prev : next));
      if (performance.now() < until) frame = requestAnimationFrame(measure);
    };
    const follow = () => {
      until = performance.now() + 500;
      if (!frame) frame = requestAnimationFrame(measure);
    };
    follow();
    const observer = new MutationObserver(follow);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "aria-expanded"] });
    window.addEventListener("resize", follow);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", follow);
      cancelAnimationFrame(frame);
    };
  }, []);
  return box;
}

/** Room for a side column on both sides of the centered column. */
const roomForSides = (box: PanelBox) => box.width >= CENTER_WIDTH + 2 * (SIDE_WIDTH + SIDE_GAP) + 16;
/** The side columns widen with the screen: what is left beside the center, keeping 48 px from it, up to 400. */
const SIDE_MAX = 400;
const sideWidth = (box: PanelBox) => Math.max(SIDE_WIDTH, Math.min(SIDE_MAX, Math.floor((box.width - CENTER_WIDTH) / 2) - SIDE_GAP - 48));

/**
 * The left column: Scheduled, from the composer's line, untitled (its days say what it is). On a
 * narrow screen it starts below the composer, over the lists.
 */
function ScheduleCard({ projectId }: { projectId: string | null }) {
  const box = usePanelBox();
  if (!box) return null;
  const top = roomForSides(box) || box.composerBottom === null ? box.composerTop : box.composerBottom + 16;
  return createPortal(
    <div className="ph-schedule-card ph-side" style={{ top, left: box.left + SIDE_GAP, width: sideWidth(box), maxHeight: `calc(100vh - ${top + box.bottom + 16}px)` }}>
      <ScheduleList projectId={projectId} />
    </div>,
    document.body,
  );
}

interface PlaceItem {
  id: string;
  name: string;
  href: string;
  current: boolean;
  running: number;
  news: number;
  /** The thread with the latest activity, and when. */
  latest: { title: string; at: number } | null;
  /** The place's next scheduled run. */
  nextRun: number | null;
}


/**
 * The right column: every project to work in, with what is going on in each (threads at work,
 * threads with news, the next run). A click switches in place. Shown when the screen has room beside
 * the centered column and bb's left sidebar (the other way to navigate) is closed.
 */
function ProjectsColumn({ places, hidden, onPick, now, project, onHome }: {
  places: PlaceItem[];
  hidden: PlaceItem[];
  onPick: (id: string) => void;
  now: number;
  /** In a project, the column is about that project: back to Home, then its context. */
  project: ProjectContextData | null;
  onHome: () => void;
}) {
  const box = usePanelBox();
  const [more, setMore] = useState(false);
  const drag = useDrag();
  const dragged = drag?.item.kind === "project" ? drag.item.projectId : null;
  // A card held over the folded "show N more" opens it, so it can land among the hidden ones.
  const overFold = !!dragged && !more && drag?.over === "places" && (() => {
    const fold = document.querySelector(".ph-place-more")?.getBoundingClientRect();
    return !!fold && drag.y >= fold.top && drag.y <= fold.bottom;
  })();
  useEffect(() => {
    if (!overFold) return;
    const timer = setTimeout(() => setMore(true), 500);
    return () => clearTimeout(timer);
  }, [overFold]);
  if (!box || box.sidebarOpen || !roomForSides(box)) return null;
  const top = box.composerTop;
  const width = sideWidth(box);
  const left = box.right - SIDE_GAP - width;
  const style = { top, left, width, maxHeight: `calc(100vh - ${top + box.bottom + 16}px)` };
  if (project) {
    // The project's widgets from the composer's line, Back to Home just above them.
    return createPortal(
      <>
        <button type="button" className="ph-side-title ph-back" style={{ top: top - BACK_HEIGHT - 8, left }} onClick={onHome}>
          <Icon name="ArrowLeft" className="ph-back-icon" aria-hidden />
          Home
        </button>
        <aside className="ph-side ph-places ph-project-context" aria-label="Project" style={style}>
          <ProjectContext data={project} />
        </aside>
      </>,
      document.body,
    );
  }
  // A card per place: its name with what is going on, the latest thread, the next run.
  const card = (p: PlaceItem, hiddenCard: boolean) => {
    const { emoji, text } = splitPlaceName(p.name);
    const quiet = !p.running && !p.news;
    return (
      <a
        key={p.id}
        className="ph-place-card"
        href={p.href}
        aria-current={p.current ? "page" : undefined}
        data-ph-quiet={quiet || undefined}
        data-ph-place-id={p.id}
        data-ph-hidden={hiddenCard || undefined}
        data-ph-dragged={dragged === p.id || undefined}
        draggable={false}
        onPointerDown={e => pressToDrag(e, { kind: "project", projectId: p.id, label: p.name })}
        onClick={e => {
          if (!plainClick(e)) return;
          e.preventDefault();
          onPick(p.id);
        }}
      >
        <span className="ph-place-head">
          {emoji ? <span className="ph-place-emoji">{emoji}</span> : null}
          <span className="ph-place-name">{text}</span>
          {p.news ? <span className="ph-place-badge ph-place-news" title={`${p.news} with news`}>{p.news} new</span> : null}
          {/* The corner: threads at work, else the next run. */}
          {p.running ? (
            <span className="ph-place-badge" title={`${p.running} at work`}>
              <StatusGlyph indicator="runtime" />
              {p.running}
            </span>
          ) : p.nextRun ? (
            <span className="ph-place-badge ph-place-next" title={`Next run ${formatNextRun(p.nextRun, now)}`}>
              <Icon name="Clock" className="ph-place-clock" aria-hidden />
              {formatNextRunShort(p.nextRun, now)}
            </span>
          ) : null}
        </span>
        {p.latest ? (
          <span className="ph-place-latest">
            <span className="ph-place-latest-title">{p.latest.title}</span>
            <span className="ph-place-latest-at">{formatStamp(p.latest.at, now)}</span>
          </span>
        ) : (
          <span className="ph-place-latest">No threads yet</span>
        )}
      </a>
    );
  };
  return createPortal(
    <nav className="ph-side ph-places" aria-label="Projects" style={style}>
      <div className="ph-place-cards" data-ph-drop="places">
        {places.map(p => card(p, false))}
        {hidden.length ? (
          <>
            <button type="button" className="ph-schedule-more ph-place-more" aria-expanded={more} onClick={() => setMore(m => !m)}>
              {more ? "show less" : `show ${hidden.length} more`}
            </button>
            {more ? hidden.map(p => card(p, true)) : null}
          </>
        ) : null}
      </div>
    </nav>,
    document.body,
  );
}

interface ProjectContextData {
  id: string;
  name: string;
  /** The project checkout's folder and the machine it is on, from the project's threads. */
  path: string | null;
  hostId: string | null;
  hostName: string | null;
  /** Threads working in their own worktree right now. */
  worktrees: number;
}

/** "/Users/x/projects/creators_crm" → "~/projects/creators_crm". */
const shortPath = (path: string) => path.replace(/^\/Users\/[^/]+/, "~");

/**
 * Widgets about the project in view: where it lives (folder, machine), the state of its checkout
 * (branch, uncommitted changes, a merge or rebase in progress, worktrees at work), and its activity.
 */
function ProjectContext({ data }: { data: ProjectContextData }) {
  const checkout = experimental_useCheckoutState({ hostId: data.hostId, projectId: data.id });
  const { emoji, text } = splitPlaceName(data.name);
  // A merge, rebase or the like left half done in the checkout.
  const op = checkout.operation as { kind?: string; hasConflicts?: boolean } | null | undefined;
  const operation = op?.kind && op.kind !== "none" ? `${op.kind[0].toUpperCase()}${op.kind.slice(1)}${op.hasConflicts ? " with conflicts" : ""}` : null;
  return (
    <div className="ph-widgets">
      <section className="ph-widget">
        <div className="ph-widget-title">
          {emoji ? <span className="ph-place-emoji">{emoji}</span> : null}
          {text}
        </div>
        {data.path ? (
          <div className="ph-widget-line" title={data.path}>
            <Icon name="Folder" className="ph-widget-icon" aria-hidden />
            <span className="ph-widget-text">{shortPath(data.path)}</span>
          </div>
        ) : null}
        {data.hostName ? (
          <div className="ph-widget-line">
            {/* Lucide laptop; bb's icon set has none. */}
            <svg className="ph-widget-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9m16 0H4m16 0 1.28 2.55a1 1 0 0 1-.9 1.45H3.62a1 1 0 0 1-.9-1.45L4 16" />
            </svg>
            <span className="ph-widget-text">{data.hostName}</span>
          </div>
        ) : null}
      </section>
      <section className="ph-widget">
        <div className="ph-widget-label">Checkout</div>
        {checkout.isGit === false ? (
          <div className="ph-widget-line ph-widget-muted">Not a git repository</div>
        ) : (
          <>
            <div className="ph-widget-line">
              <Icon name="GitBranch" className="ph-widget-icon" aria-hidden />
              <span className="ph-widget-text">{checkout.detached ? "Detached HEAD" : checkout.currentBranch ?? "…"}</span>
              {checkout.dirty ? <span className="ph-widget-flag" title="Uncommitted changes">changes</span> : <span className="ph-widget-ok">clean</span>}
            </div>
            {operation ? <div className="ph-widget-line ph-widget-warn">{operation} in progress</div> : null}
            {data.worktrees ? (
              <div className="ph-widget-line ph-widget-muted">
                {data.worktrees} thread{data.worktrees === 1 ? "" : "s"} in worktrees
              </div>
            ) : null}
          </>
        )}
      </section>
    </div>
  );
}

/** "🎬 CREATORS" → emoji and the rest. */
function splitPlaceName(name: string): { emoji: string | null; text: string } {
  const m = /^(\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*\s*)/u.exec(name);
  return m ? { emoji: m[1].trim(), text: name.slice(m[1].length) } : { emoji: null, text: name };
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** bb's compact (phone) layout: below its md breakpoint the New thread screen is a different page. */
const COMPACT = "(max-width: 767px)";

function useCompact(): boolean {
  const [compact, setCompact] = useState(() => window.matchMedia(COMPACT).matches);
  useEffect(() => {
    const query = window.matchMedia(COMPACT);
    const update = () => setCompact(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return compact;
}

/**
 * The project home is built for the wide New thread screen. bb's phone layout stacks the composer
 * over its own Recent list, so there the plugin steps aside and bb's native screen stays as is
 * (the layout CSS keys on the board being present).
 */
export function ProjectBoard(props: PluginHomepageSectionProps) {
  return useCompact() ? <CompactRecentFilter /> : <WideProjectBoard {...props} />;
}

/** bb's phone Recent list: the section headed by this id, rows as list items with a thread link. */
const RECENTS_HEADING = "root-compose-mobile-recents";
const THREAD_HREF = /^\/projects\/([^/]+)\/threads\//;

/**
 * On the phone the native Recent list follows the composer's project: with a project selected only
 * its threads stay; with No project (home) every thread shows. Rows are hidden, not removed, so bb
 * keeps owning the list.
 */
function CompactRecentFilter() {
  const composer = useComposer();
  const { projects } = experimental_useSidebarThreads();
  const selected = composer.selection?.projectId ?? null;
  const personal = projects.find(p => p.isPersonal)?.id ?? null;
  const filter = selected && selected !== personal ? selected : null;
  useEffect(() => {
    const apply = () => {
      const section = document.getElementById(RECENTS_HEADING)?.closest("section");
      if (!section) return;
      let shown = 0;
      for (const row of Array.from(section.querySelectorAll<HTMLElement>("li"))) {
        const href = row.querySelector("a[href]")?.getAttribute("href") ?? "";
        const project = THREAD_HREF.exec(href)?.[1] ?? null;
        const hide = !!filter && project !== filter;
        if (hide) row.dataset.phOtherProject = "";
        else {
          delete row.dataset.phOtherProject;
          shown++;
        }
      }
      if (filter && !shown) section.dataset.phRecentEmpty = "";
      else delete section.dataset.phRecentEmpty;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      document.querySelectorAll("[data-ph-other-project]").forEach(e => e.removeAttribute("data-ph-other-project"));
      document.querySelectorAll("[data-ph-recent-empty]").forEach(e => e.removeAttribute("data-ph-recent-empty"));
    };
  }, [filter]);
  return null;
}

const dayName = (at: number) => new Date(at).toLocaleString("en-GB", { weekday: "short", hour: "numeric", minute: "2-digit" });

interface DropDeps {
  createSnooze: (threadId: string, projectId: string, runAt: number) => Promise<void>;
  reschedule: ReturnType<typeof useReschedule>;
  threads: { pin(a: { threadId: string }): Promise<unknown>; unpin(a: { threadId: string }): Promise<unknown>; reorderPinned(a: { threadId: string; previousThreadId: string | null; nextThreadId: string | null }): Promise<unknown> };
  /** Move a project card before another (null: last on its side of "show N more"), in the thread list's own order and hidden set. */
  moveProject: (projectId: string, toHidden: boolean, before: string | null) => Promise<void>;
}

/**
 * Where a project card dropped among the cards lands. "show N more" splits the one list: above it the
 * shown projects, below it (or on it, folded) the hidden ones. Within a side, before the first card
 * whose middle is below the pointer.
 */
function placeSlot(list: Element, y: number, draggedId: string): { hidden: boolean; before: string | null; lineY: number } {
  const fold = list.querySelector(".ph-place-more")?.getBoundingClientRect();
  const hidden = !!fold && y >= fold.top;
  const cards = Array.from(list.querySelectorAll<HTMLElement>(".ph-place-card[data-ph-place-id]")).filter(
    c => c.dataset.phPlaceId !== draggedId && c.hasAttribute("data-ph-hidden") === hidden,
  );
  const boxes = cards.map(c => c.getBoundingClientRect());
  const index = boxes.findIndex(b => y < b.top + b.height / 2);
  const before = index < 0 ? null : cards[index].dataset.phPlaceId ?? null;
  const end = boxes.length ? boxes[boxes.length - 1].bottom + 4 : hidden && fold ? fold.bottom + 2 : list.getBoundingClientRect().top;
  const lineY = index < 0 ? (!hidden && fold && !boxes.length ? fold.top - 4 : end) : boxes[index].top - 4;
  return { hidden, before, lineY };
}

/** The gap a dragged project card would land in, as a line. */
function PlaceDropLine() {
  const drag = useDrag();
  if (!drag || drag.item.kind !== "project" || drag.over !== "places") return null;
  const list = document.querySelector("[data-ph-drop=places]");
  if (!list) return null;
  const { lineY } = placeSlot(list, drag.y, drag.item.projectId);
  const box = list.getBoundingClientRect();
  return createPortal(<div className="ph-pin-drop-line" style={{ top: lineY - 1, left: box.left, width: box.width }} />, document.body);
}

/**
 * Where a thread dropped in Pinned lands: before the first pin whose middle is below the pointer.
 * Its neighbours, and the y of the gap, for the line drawn while dragging.
 */
function pinSlot(section: Element, y: number, draggedId: string): { previous: string | null; next: string | null; lineY: number } {
  const rows = Array.from(section.querySelectorAll<HTMLElement>("a.ph-row[data-ph-thread-id]")).filter(r => r.dataset.phThreadId !== draggedId);
  const boxes = rows.map(r => r.getBoundingClientRect());
  const index = boxes.findIndex(b => y < b.top + b.height / 2);
  const next = index < 0 ? null : rows[index].dataset.phThreadId ?? null;
  const previous = (index < 0 ? rows[rows.length - 1] : rows[index - 1])?.dataset.phThreadId ?? null;
  const lineY = index < 0 ? (boxes.length ? boxes[boxes.length - 1].bottom : section.getBoundingClientRect().bottom - 4) : boxes[index].top;
  return { previous, next, lineY };
}

/** The gap a thread dragged over Pinned would land in, as a line. */
function PinDropLine() {
  const drag = useDrag();
  if (!drag || drag.item.kind !== "thread" || drag.over !== "pinned") return null;
  const section = document.querySelector("[data-ph-drop=pinned]");
  if (!section) return null;
  const { lineY } = pinSlot(section, drag.y, drag.item.threadId);
  const box = section.getBoundingClientRect();
  return createPortal(<div className="ph-pin-drop-line" style={{ top: lineY - 1, left: box.left + 4, width: box.width - 8 }} />, document.body);
}

async function handleDrop({ item, target, element, y }: Drop, deps: DropDeps): Promise<void> {
  if (item.kind === "project") {
    if (target !== "places") return;
    const slot = placeSlot(element, y, item.projectId);
    return deps.moveProject(item.projectId, slot.hidden, slot.before);
  }
  const day = target.startsWith("day:") ? target.slice(4) : null;
  if (item.kind === "line") {
    const a = item.automation;
    if (target === "later") return openReschedule(a);
    if (!day || a.nextRunAt == null) return;
    const delta = dayDelta(a.nextRunAt, atLocal(day, "12:00"));
    if (!delta) return;
    if (a.trigger?.triggerType === "schedule") {
      // A recurring automation moves as a whole: its rule shifts by the same days.
      const before = a.trigger.cron ?? "";
      const cron = cronShiftDays(before, delta);
      const timezone = a.trigger.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!cron) return showToast({ text: `"${a.name}" repeats in a way that cannot move by days` });
      await deps.reschedule(a, { triggerType: "schedule", cron, timezone });
      return showToast({
        text: `Every run of "${a.name}" moved by ${delta > 0 ? "+" : ""}${delta} day${Math.abs(delta) === 1 ? "" : "s"}`,
        undo: () => void deps.reschedule(a, { triggerType: "schedule", cron: before, timezone }),
      });
    }
    // A one-off keeps its time on the new day; a time already past asks for another.
    const d = new Date(a.nextRunAt);
    const runAt = atLocal(day, `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`);
    if (runAt <= Date.now()) return openReschedule(a, day);
    const before = a.nextRunAt;
    await deps.reschedule(a, { triggerType: "once", runAt });
    return showToast({ text: `Moved to ${dayName(runAt)}`, undo: () => void deps.reschedule(a, { triggerType: "once", runAt: before }) });
  }
  // A thread.
  if (day || target === "later") {
    const runAt = day ? atLocal(day, "09:00") : 0;
    if (!day || runAt <= Date.now()) return openSnooze(item.threadId, item.projectId, day ?? undefined);
    await deps.createSnooze(item.threadId, item.projectId, runAt);
    return showToast({ text: `Snoozed until ${dayName(runAt)}` });
  }
  if (target === "pinned") {
    const { previous, next } = pinSlot(element, y, item.threadId);
    if (!item.pinned) await deps.threads.pin({ threadId: item.threadId });
    await deps.threads.reorderPinned({ threadId: item.threadId, previousThreadId: previous, nextThreadId: next });
    return;
  }
  if (target === "threads" && item.pinned) await deps.threads.unpin({ threadId: item.threadId });
}

function WideProjectBoard({ projectId: routeProjectId }: PluginHomepageSectionProps) {
  // The slot's projectId is null on the plain compose route; the composer's selected project is the one in view.
  const composer = useComposer();
  const projectId = routeProjectId ?? composer.selection?.projectId ?? null;
  const sidebar = experimental_useSidebarThreads();
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const now = useNow();
  const automations = experimental_useRpcQuery({
    pluginId: "automations",
    contract: automationsContract,
    method: "automations_list",
    input: { projectId: projectId ?? "" },
    enabled: !!projectId,
  });
  const project = sidebar.projects.find(p => p.id === projectId) ?? null;
  const topBar = useComposeTopBar();
  useChromeRowPlacement(topBar);
  const actionKeys = useRowActionKeys();
  const automationActions = useAutomationActions(automations.refetch);
  useCloseOldScheduleTab();
  // What a drop means (see dnd.tsx): schedule lines move to another day; threads go into the schedule
  // (a snooze), into Pinned at a place, between pins, or out of Pinned.
  const createSnooze = useCreateSnooze();
  const reschedule = useReschedule();
  // Set once the project cards are known (below).
  const moveProjectRef = useRef<DropDeps["moveProject"]>(async () => {});
  const moveProject = useCallback<DropDeps["moveProject"]>((id, toHidden, before) => moveProjectRef.current(id, toHidden, before), []);
  const onDrop = useCallback(
    (drop: Drop) =>
      void handleDrop(drop, { createSnooze, reschedule, threads: sdk.threads, moveProject }).catch(e => showToast({ text: e instanceof Error ? e.message : String(e) })),
    [createSnooze, reschedule, sdk.threads, moveProject],
  );
  useDropHandler(onDrop);

  // Every automation with its project: home's schedule and which threads automations drive.
  const allAutomations = experimental_useRpcQuery({
    pluginId: "automations",
    contract: automationsContract,
    method: "automations_overview",
    input: null,
  });
  useAutomationsRefresh(automations.refetch, allAutomations.refetch);
  // Until this project's own list arrives, its automations from the overview fill in, so the schedule
  // does not blink empty when switching projects; a list still held from the previous project is filtered out.
  const projectAutomations = useMemo(
    () =>
      (automations.data ?? allAutomations.data?.automations.map(e => e.automation) ?? []).filter(
        a => a.projectId === projectId,
      ),
    [automations.data, allAutomations.data, projectId],
  );
  const everyAutomation = useMemo(
    () => [...projectAutomations, ...(allAutomations.data?.automations.map(e => e.automation) ?? [])],
    [projectAutomations, allAutomations.data],
  );
  const authorTurns = useResidentAuthorTurns(sidebar.threads, everyAutomation);
  const board = useMemo(
    () => (projectId ? buildBoard(sidebar.threads, projectAutomations, projectId, now, authorTurns) : null),
    [sidebar.threads, projectAutomations, projectId, now, authorTurns],
  );
  // A swipe back from the thread returns to the screen it was opened from (see origin.ts).
  const atHomeRef = useRef(false);
  const open: Open = t => {
    rememberOrigin(t.id, atHomeRef.current ? "home" : "project");
    navigate.toThread(t.id);
  };

  // "No project" is bb's personal project: the home of all projects.
  const personal = sidebar.projects.find(p => p.isPersonal) ?? null;
  const atHome = !project || project.isPersonal;
  atHomeRef.current = atHome;
  const goHome = () => {
    if (personal) void composer.setSelection({ projectId: personal.id });
  };
  // Home and project homes are one screen adapting to the selected project: switching the composer's
  // project keeps it mounted, where a route change would tear the page down to bb's skeleton.
  const goProject = (id: string) => void composer.setSelection({ projectId: id });
  // Swipe right on a project's New thread screen goes back to the home screen.
  useEffect(() => {
    if (atHome || !personal) return;
    return attachSwipeBack(document, {
      area: () => frameOf(topBar),
      onBack: () => void composer.setSelection({ projectId: personal.id }),
      target: () => ({ home: true }),
    });
  }, [atHome, personal?.id, topBar, composer]);

  // At home the top bar lists the projects, like tabs, in the thread list's order.
  const arrangement = useProjectArrangement(projectId);
  // The top bar lists the projects as tabs, in the thread list's order, at home and in every project;
  // a project hidden in the thread list still gets its tab while it is the one in view.
  const tabs = useMemo(() => {
    const listed = projectTabs(sidebar.projects, sidebar.threads, arrangement.order, arrangement.hidden);
    if (atHome || !projectId || listed.some(t => t.id === projectId)) return listed;
    const current = projectTabs(sidebar.projects, sidebar.threads, [`project:${projectId}`], []).find(t => t.id === projectId);
    return current ? [...listed, current] : listed;
  }, [atHome, projectId, sidebar.projects, sidebar.threads, arrangement.order, arrangement.hidden]);
  // Home overview: what is live across every project, those hidden in the thread list included
  // (hiding a project there only takes it off the chips), and every project's schedule.
  const overview = useMemo(
    () =>
      atHome
        ? buildOverview(
            sidebar.threads,
            (allAutomations.data?.automations ?? []).map(e => e.automation),
            sidebar.projects.filter(p => !p.isPersonal).map(p => p.id),
            personal?.id ?? null,
            now,
            authorTurns,
          )
        : null,
    [atHome, sidebar.threads, allAutomations.data, sidebar.projects, personal?.id, now, authorTurns],
  );
  const projectLabel = useMemo(() => {
    const names = new Map(sidebar.projects.map(p => [p.id, p.name] as const));
    return (projectId: string) => (projectId === personal?.id ? undefined : names.get(projectId));
  }, [sidebar.projects, personal?.id]);
  // Home shows the same board as a project, across every project.
  const view = overview ?? board;
  const previewTargets = useMemo(
    () =>
      view
        ? [...view.pinned, ...view.running, ...view.inProgress].map(r => ({
            id: r.thread.id,
            updatedAt: r.thread.updatedAt,
            live: r.working,
          }))
        : [],
    [view],
  );
  const previews = usePreviews(sdk.threads, previewTargets);

  useEffect(() => {
    const frame = frameOf(topBar);
    if (!frame) return;
    if (atHome) frame.setAttribute("data-ph-home", "");
    else frame.removeAttribute("data-ph-home");
    return () => frame.removeAttribute("data-ph-home");
  }, [topBar, atHome]);

  const more = useMemo(() => hiddenProjects(sidebar.projects, arrangement.hidden), [sidebar.projects, arrangement.hidden]);
  // The top bar: where you are as a title, then the other places as quiet links, one click away.
  const splitEmoji = (name: string) => {
    // A leading emoji stays out of the shimmer, which would paint it as a grey box.
    const m = /^(\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*\s*)/u.exec(name);
    return m ? { emoji: m[1].trim(), text: name.slice(m[1].length) } : { emoji: null, text: name };
  };
  const placeName = (name: string) => {
    const { emoji, text } = splitEmoji(name);
    return (
      <>
        {emoji ? <span className="ph-project-emoji">{emoji}</span> : null}
        <span className="ph-project-name">{text}</span>
      </>
    );
  };
  // The heading over the composer: where you are. At home, the projects to go into, one click each;
  // in a project, its name, which lists the other places to switch to.
  // Each place's live counts, for the right column and the heading's status line.
  const everyAutomationList = useMemo(() => allAutomations.data?.automations.map(e => e.automation) ?? [], [allAutomations.data]);
  const countsOf = useCallback(
    (id: string) => {
      const b = buildBoard(sidebar.threads, everyAutomationList.filter(a => a.projectId === id), id, now, authorTurns);
      const all = [...b.pinned, ...b.running, ...b.inProgress];
      const at = (r: BoardRow) => Math.max(r.thread.updatedAt, r.thread.latestAttentionAt ?? 0);
      const latest = all.reduce<BoardRow | null>((best, r) => (!best || at(r) > at(best) ? r : best), null);
      const nextRun = b.scheduled
        .map(r => r.automation.nextRunAt)
        .filter((x): x is number => x != null && x >= now)
        .sort((x, y) => x - y)[0] ?? null;
      return {
        running: all.filter(r => r.working).length,
        news: all.filter(r => r.attention || (r.thread.isUnread && !r.background)).length,
        latest: latest ? { title: latest.thread.displayTitle, at: at(latest) } : null,
        nextRun,
      };
    },
    [sidebar.threads, everyAutomationList, now, authorTurns],
  );
  const placeItem = (id: string, name: string, href: string): PlaceItem => ({ id, name, href, current: atHome ? id === personal?.id : id === projectId, ...countsOf(id) });
  // The project cards at home; Home itself is the page they are on, so it has no card. The heading's
  // menu still offers Home from inside a project.
  const places: PlaceItem[] = tabs.map(t => placeItem(t.id, t.name, t.href));
  const homeItem: PlaceItem | null = personal ? placeItem(personal.id, "Home", personal.href) : null;
  // Behind "show N more": the projects hidden in the thread list, in its order like the shown ones.
  const rank = new Map(arrangement.order.map((k, i) => [k, i] as const));
  const hiddenPlaces: PlaceItem[] = more
    .filter(m => !tabs.some(t => t.id === m.id))
    .sort((a, b) => (rank.get(`project:${a.id}`) ?? Infinity) - (rank.get(`project:${b.id}`) ?? Infinity))
    .map(m => placeItem(m.id, m.name, m.href));
  const pick = (id: string) => (id === personal?.id ? goHome() : goProject(id));
  // A card dragged among the others moves the project in the thread list's own order (the sidebar's too).
  const setPreference = experimental_useRpcMutation({ pluginId: "thread-list", contract: threadListWriteContract, method: "setPreference" });
  // Across "show N more" it also hides or shows the project in the thread list.
  moveProjectRef.current = async (id, toHidden, before) => {
    const cards = [...places.map(p => ({ id: p.id, hidden: false })), ...hiddenPlaces.map(p => ({ id: p.id, hidden: true }))];
    const next = placeProject(arrangement.order, arrangement.hidden, cards, id, toHidden, before);
    if (next.order.join() !== arrangement.order.join()) await setPreference.mutate({ key: "sectionOrder", value: next.order });
    if (next.hidden.join() !== arrangement.hidden.join()) await setPreference.mutate({ key: "hiddenGroups", value: next.hidden });
    arrangement.refetch();
  };
  // In a project, the left column describes it: its checkout from the project's own threads.
  const projectContext: ProjectContextData | null = (() => {
    if (atHome || !project) return null;
    const mine = sidebar.threads.filter(t => t.projectId === project.id && !t.isArchived);
    const local = mine.find(t => t.environment?.path && t.environment.isWorktree === false) ?? mine.find(t => t.environment?.path);
    return {
      id: project.id,
      name: project.name,
      path: local?.environment?.isWorktree === false ? local.environment.path : null,
      hostId: local?.host?.id ?? null,
      hostName: local?.host?.name ?? null,
      worktrees: mine.filter(t => t.environment?.isWorktree && WORKING.has(t.runtimeStatus)).length,
    };
  })();

  // The heading over the composer: the place in view (its name lists the other places to switch
  // to), and one quiet line of what is going on in it.
  const status = (() => {
    if (!view) return "";
    const working = [...view.pinned, ...view.running].filter(r => r.working).length;
    const fresh = [...view.pinned, ...view.running, ...view.inProgress].filter(r => r.attention || (r.thread.isUnread && !r.background)).length;
    const next = view.scheduled
      .map(r => r.automation.nextRunAt)
      .filter((at): at is number => at != null && at >= now)
      .sort((a, b) => a - b)[0];
    const parts = [working ? `${working} running` : null, fresh ? `${fresh} new` : null, next ? `next run ${formatNextRun(next, now)}` : null].filter(Boolean);
    return parts.length ? parts.join(" · ") : "Nothing running";
  })();
  const heading = (
    <div className="ph-heading">
      <h1 className="ph-heading-title">
        <MoreProjects
          projects={[...(homeItem ? [homeItem] : []), ...places, ...hiddenPlaces].filter(p => !p.current).map(p => ({ id: p.id, name: p.name, href: p.href }))}
          onOpen={pick}
          label={atHome ? <span className="ph-project-name">Home</span> : placeName(project?.name ?? "")}
        />
      </h1>
      <div className="ph-heading-status">{status}</div>
    </div>
  );
  const headingHolder = useHeadingHolder(frameOf(topBar));

  const crumb = topBar
    ? createPortal(
        <span className="ph-crumb-row" />,
        topBar,
      )
    : null;

  if (!projectId || !view) return crumb;
  const label = (r: BoardRow) => (overview ? projectLabel(r.thread.projectId) : undefined);
  const rows = (list: readonly BoardRow[]) =>
    list.map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} project={label(r)} />);
  const recent = byRecency([...view.running, ...view.inProgress]);
  return (
    <div className="ph-board" data-ph-board="">
      {crumb}
      {headingHolder ? createPortal(heading, headingHolder) : null}
      <ScheduleCard projectId={projectId} />
      <ProjectsColumn places={places} hidden={hiddenPlaces} onPick={pick} now={now} project={projectContext} onHome={goHome} />
      <DragGhost />
      <PinDropLine />
      <PlaceDropLine />
      <DropToast />
      {sidebar.status === "loading" ? <p className="ph-empty">Loading…</p> : null}
      {/* Under the composer: Pinned in pin order, then every other thread newest first, like a
          messenger; whether a thread runs, has news or waits shows in its row. */}
      <Group label="Pinned" count={view.pinned.length} countTone={view.pinned.length > 4 ? "bad" : view.pinned.length >= 3 ? "warn" : undefined} drop="pinned">
        {rows(view.pinned)}
      </Group>
      {/* The archive is bb's own page, filtered to this project. */}
      <Group
        label="Threads"
        count={recent.length}
        // At home Threads holds only some threads: an unpinned project thread would drop out of sight.
        drop={overview ? undefined : "threads"}
        action={
          <button type="button" className="ph-archived-link" onClick={() => openArchived(overview ? null : project?.name ?? null)}>
            Archived
            {/* Lucide arrow-up-right: it leads to another page; shown on hover. */}
            <svg className="ph-archived-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M7 7h10v10M7 17 17 7" />
            </svg>
          </button>
        }
      >
        {recent.length ? (
          rows(recent)
        ) : (
          // Pinned and scheduled threads live elsewhere on the screen, so "no other" rather than "none".
          <EmptyNote
            icon={THREADS_ICON}
            text={overview ? "Nothing running or new" : view.pinned.length || view.scheduled.length ? "No other threads" : "No threads in this project yet"}
          />
        )}
      </Group>
    </div>
  );
}
