import { createPortal, flushSync } from "react-dom";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import {
  ThreadTitle,
  experimental_Icon as Icon,
  experimental_ProviderIcon as ProviderIcon,
  experimental_useProviders,
  experimental_ThreadStatusGlyph as StatusGlyph,
  experimental_useRpcMutation,
  experimental_useThreadActions,
  experimental_useAppPanel,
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
import { automationActionsContract, automationsContract, type Automation } from "./contracts";
import { formatEvery, formatNextRun, formatNextRunShort, formatRunDay, formatStamp, formatTime, readDraft } from "./format";
import { buildBoard, buildOverview, foldRepeats, isLastActivity, ranRuns, threadAutomations, threadLastRuns, threadPlan, cronOccurrences, cronShiftDays, dayDelta, residentThreadIds, WORKING, type BoardRow, type BoardThread, type ScheduledRow } from "./model";
import { automationRunSeq, useAuthorTurns, usePreviews, type Preview } from "./previews";
import { DragGhost, DropToast, pressToDrag, showToast, tileSlot, useDrag, useDropHandler, type Drop, type DragItem } from "./dnd";
import { AUTOMATIONS_CHANGED, atLocal, isoDay, openReschedule, openSnooze, useCreateSnooze, useReschedule } from "./snooze";
import { frameOf, useChromeRowPlacement, useComposeTopBar } from "./crumb";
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
  // By the last message, as the row's stamp shows it; updatedAt also moves on read or pin changes.
  const at = (r: BoardRow) => r.thread.latestAttentionAt || r.thread.updatedAt;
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
  // The thread's schedule, as chips under its text: it is long-running work, and when it runs next.
  const runs = t.isArchived ? [] : row.runs;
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
      data-ph-loud={(!t.isArchived && (row.working || row.attention || t.isUnread)) || undefined}
      onClick={e => {
        if (!plainClick(e)) return;
        e.preventDefault();
        onOpen(t);
      }}
    >
      <span className="ph-glyph" data-ph-status={hasStatus || row.childOnly || row.background || undefined}>
        <span className="ph-glyph-status">
          {row.childOnly && !row.attention ? (
            // Only a child thread works, the thread itself is idle: bb's child-thread icon shining
            // in place of its loader, as in the sidebar.
            <Icon name="ChildThread" className="ph-child-icon animate-shine-icon" aria-label="Child thread working; this thread is idle" />
          ) : row.background ? (
            // bb's own glyph for a background command: the reply is in, something external still runs.
            <StatusGlyph indicator="background-command" rowStatus={rowStatus} hideIdleDraftLabel />
          ) : (
            <StatusGlyph indicator={t.indicator} rowStatus={rowStatus} archived={t.isArchived} hideIdleDraftLabel />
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
          {/* Started by an automation's run: a one-off report, safe to archive once read. */}
          {row.spawnedBy ? (
            <span className="ph-spawned" title={`Started by the automation "${row.spawnedBy}"`}>
              {/* Lucide zap. */}
              <svg className="ph-spawned-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z" />
              </svg>
              {/* A thread named after its automation needs only the mark. */}
              {t.displayTitle.startsWith(row.spawnedBy) ? null : <span className="ph-spawned-name">{row.spawnedBy}</span>}
            </span>
          ) : null}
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
        {runs.length ? (
          <span className="ph-run-chips">
            {runs.slice(0, 3).map(r => (
              <span key={r.id} className="ph-run-chip" title={r.nextRunAt ? `Next run ${formatNextRun(r.nextRunAt, now) ?? ""}` : "No run scheduled"}>
                <Icon name="Clock" className="ph-run-chip-icon" aria-hidden />
                <span className="ph-run-chip-name">{r.name}</span>
                {r.nextRunAt && r.nextRunAt >= now ? <span className="ph-run-chip-at">{formatNextRunShort(r.nextRunAt, now)}</span> : null}
              </span>
            ))}
            {runs.length > 3 ? <span className="ph-run-chip ph-run-chip-more">+{runs.length - 3}</span> : null}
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
function AutomationLine({ row, at, every, rhythm, label, past, inThread, ranIn, now, onOpen, onJump, actions, project }: {
  row: ScheduledRow;
  /** The run's time on its day; null for a paused automation. */
  at: number | null;
  /** A frequent run folded into its first of the day: the gap between runs. */
  every?: number;
  /** A recurring run that is not daily: "weekly", "every Mon, Thu". */
  rhythm?: string;
  /** The time column's text when a heading above already gives the day. */
  label?: string;
  /** A run that came in (at its time, with its news) rather than one to come. */
  past: boolean;
  /**
   * The line is in the open thread's schedule: no day heading above it, so its time says the day too
   * ("Mon 09:00"), and no thread name under it, since that thread is the one on screen.
   */
  inThread?: boolean;
  /** For a past run of an automation that starts a new thread each time: the thread that run made. */
  ranIn: PluginSidebarThread | null;
  now: number;
  onOpen: Open;
  /** In the open thread: scroll to the message this automation's run sent there. */
  onJump?: (a: Automation) => void;
  actions: AutomationActions;
  project?: string;
}) {
  const a = row.automation;
  const paused = a.enabled === false;
  const running = past && a.lastRunStatus === "running";
  // Under its day the line needs only the time.
  const when = label ?? (at == null ? null : past ? formatStamp(at, now) : inThread ? formatNextRunShort(at, now) : formatTime(at));
  const t = (row.thread as PluginSidebarThread | null) ?? ranIn;
  // Each run starts a new thread: an icon after the name says so, and the line opens the automation.
  const perRun = !a.execution?.targetThreadId && a.execution?.mode !== "script";
  // Quiet unless its thread has something unread; then bb's own unread dot.
  // Several automations can share a thread; only the line that carries its news lights up.
  // In the open thread its own state is already on screen: the line stays quiet.
  const unread = !inThread && past && !!row.news && !!t?.isUnread;
  const busy = actions.pending.has(a.id);
  // A past line is where its run's work shows: bb's loader while it or its thread's agent works.
  const working = !inThread && (running || (past && !!row.news && !!t && WORKING.has(t.runtimeStatus)));
  // An upcoming run that is not running moves: dragged to another day, or its time clicked.
  const movable = !past && !paused && a.nextRunAt != null && a.nextRunAt >= now;
  // This run is the one being dragged (a recurring automation's other runs stay).
  const drag = useDrag();
  const held = drag?.item.kind === "line" && drag.item.automation.id === a.id && drag.item.from === (at ?? undefined);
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
          {every ? <span className="ph-auto-every">{formatEvery(every)}</span> : null}
          {rhythm ? <span className="ph-auto-every">{rhythm}</span> : null}
          {/* A past run already started its thread: the icon is for runs still to come. */}
          {perRun && !past ? (
            // Lucide message-square-plus: every run opens a new thread.
            <svg className="ph-auto-new" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Each run starts a new thread">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              <path d="M12 7v6M9 10h6" />
            </svg>
          ) : null}
          {/* bb's loader or unread dot right after the name while the line carries news. */}
          {working ? (
            <span className="ph-auto-state"><StatusGlyph indicator="runtime" /></span>
          ) : unread ? (
            <span className="ph-auto-state"><StatusGlyph indicator={t!.indicator === "unread-error" ? "unread-error" : "unread-success"} /></span>
          ) : null}
        </span>
        {/* At home the project leads the second line, before the thread the run writes into. */}
        {/* The thread is left out when the name already starts with it ("<thread>: snooze"). */}
        {(() => {
          const where = !perRun && !inThread && row.thread && !a.name.startsWith(row.thread.displayTitle) ? row.thread.displayTitle : null;
          return project || where ? <span className="ph-auto-where">{[project, where].filter(Boolean).join(" · ")}</span> : null;
        })()}
      </span>
    </>
  );
  // In the open thread the line opens its automation, and says no more than it shows.
  const opensThread = !!t && !inThread;
  const title = inThread ? undefined : `${a.name} · ${perRun ? (past && t ? `ran in ${t.displayTitle}` : "each run starts a new thread") : `runs in ${t?.displayTitle ?? "its thread"}`}`;
  return (
    <div
      className="ph-row-wrap"
      data-ph-vt=""
      style={{ "--ph-vt": `ph-run-${a.id}-${at ?? "paused"}` } as CSSProperties}
      data-ph-movable={movable || undefined}
      data-ph-dragged={held || undefined}
      onPointerDown={movable ? e => pressToDrag(e, { kind: "line", automation: a, label: a.name, from: at ?? undefined }) : undefined}
    >
      {opensThread && t ? (
        <a
          className="ph-row ph-auto-row"
          draggable={false}
          data-ph-unread={unread || working || undefined}
          data-ph-past={past || undefined}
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
        // No thread to open: the line opens the automation.
        <a
          className="ph-row ph-auto-row"
          draggable={false}
          data-ph-past={past || undefined}
          href={`/plugins/automations/automations/${encodeURIComponent(a.projectId)}/${encodeURIComponent(a.id)}`}
          title={title}
          onClick={e => {
            if (!plainClick(e)) return;
            e.preventDefault();
            // A past run scrolls to its message; a run to come opens the automation, where its prompt is.
            if (inThread && past && onJump) onJump(a);
            else openAutomation(a.projectId, a.id);
          }}
        >
          {body}
        </a>
      )}
      <span className="ph-actions">
        {/* In the open thread only the way to the automation itself; pause and the rest live there. */}
        {opensThread && t ? <ScheduleThreadActions thread={t} /> : null}
        {inThread ? null : paused ? (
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
/** A full press, as a pointer would make it: bb's pickers open on pointer events, not on a bare click. */
function press(el: HTMLElement): void {
  const at = el.getBoundingClientRect();
  const init = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: at.left + at.width / 2, clientY: at.top + at.height / 2 };
  el.dispatchEvent(new PointerEvent("pointerdown", { ...init, pointerType: "mouse", isPrimary: true }));
  el.dispatchEvent(new MouseEvent("mousedown", init));
  el.dispatchEvent(new PointerEvent("pointerup", { ...init, pointerType: "mouse", isPrimary: true }));
  el.dispatchEvent(new MouseEvent("mouseup", init));
  el.dispatchEvent(new MouseEvent("click", init));
}

function openArchived(projectName: string | null): void {
  window.history.pushState(window.history.state, "", "/settings/archived");
  window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
  if (!projectName) return;
  // The page keeps its filter in component state and mounts a moment after the route changes; a
  // press too early is lost. Until the picker reads the project: pick it when the list is open, else
  // open the list, every 250 ms for up to 6 s.
  const until = Date.now() + 6000;
  const step = () => {
    // The archive page's own picker, beside its search box; the composer's picker looks the same.
    const search = document.querySelector("input[aria-label='Search archived threads']");
    let scope: Element | null = search;
    while (scope && !scope.querySelector("button[aria-label^='Project:']")) scope = scope.parentElement;
    const picker = scope?.querySelector<HTMLButtonElement>("button[aria-label^='Project:']");
    if (picker?.getAttribute("aria-label") === `Project: ${projectName}`) return;
    const option = Array.from(document.querySelectorAll<HTMLElement>("[role=option]")).find(o => o.textContent?.trim() === projectName);
    if (option) press(option);
    else if (picker && picker.getAttribute("aria-expanded") !== "true") press(picker);
    if (Date.now() < until) setTimeout(step, 250);
  };
  setTimeout(step, 150);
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

/** One line in a day: an automation's run there, past (it came in) or coming. */
interface DayLine {
  row: ScheduledRow;
  /** When it runs or ran; null for a paused automation. */
  at: number | null;
  past: boolean;
  every?: number;
}
type Day = { label: string; lines: DayLine[]; later?: boolean; date?: string; num?: number; meta?: string; today?: boolean };

/** How far ahead the schedule reads: two weeks, scrolled rather than folded. */
const SCHEDULE_DAYS = 14;

/**
 * The runs of an automation from now to `to`: every run of a recurring one (its cron read here, and
 * trusted only when its first run is the one bb reports next), else its next run.
 */
function runsOf(a: Automation, now: number, to: number): number[] {
  if (a.enabled === false || a.nextRunAt == null || a.nextRunAt < now || a.nextRunAt > to) return [];
  if (a.trigger?.triggerType !== "schedule" || !a.trigger.cron) return [a.nextRunAt];
  const runs = cronOccurrences(a.trigger.cron, now, to);
  return runs && runs.length && Math.abs(runs[0] - a.nextRunAt) < 60_000 ? runs : [a.nextRunAt];
}

/**
 * The schedule ahead as a calendar: two weeks from today, empty days too, each run at its time and a
 * recurring automation on every day it runs. Runs that came in sit at the top of today, above the now
 * line (see ScheduleList). Paused automations are not here (Automations lists them).
 */
function weekDays(rows: readonly ScheduledRow[], now: number): Day[] {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + SCHEDULE_DAYS);
  const lines: (DayLine & { date: string })[] = [];
  for (const row of rows) {
    // A frequent automation shows once a day, at its first run there, with how often it runs.
    for (const { at, every } of foldRepeats(runsOf(row.automation, now, end.getTime() - 1), at => isoDay(new Date(at)))) {
      lines.push({ row: { ...row, news: false }, at, every, past: false, date: isoDay(new Date(at)) });
    }
  }
  return Array.from({ length: SCHEDULE_DAYS }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const date = isoDay(d);
    return {
      label: date,
      lines: lines.filter(l => l.date === date).sort((x, y) => (x.at ?? 0) - (y.at ?? 0)),
      date,
      num: d.getDate(),
      meta: `${d.toLocaleString("en-GB", { month: "short" })}, ${d.toLocaleString("en-GB", { weekday: "short" })}`,
      today: i === 0,
    };
  });
}

/**
 * Applies a change to the schedule inside a view transition: lines both states share move to their
 * new place, the others fade out or in (see .ph-vt in app.css). Without support, or with reduced
 * motion, it just applies.
 */
function animate(update: () => void) {
  const doc = document as Document & { startViewTransition?: (update: () => void) => { finished: Promise<void> } };
  if (!doc.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return update();
  const root = document.documentElement;
  root.classList.add("ph-vt");
  doc.startViewTransition(() => flushSync(update)).finished.finally(() => root.classList.remove("ph-vt"));
}

/**
 * Scheduled as a week: news first, then each day's runs, then paused automations. Follows the
 * composer's project; at home, every project's.
 */
export function ScheduleList({ projectId: placeId, activeThreadId = null }: { projectId: string | null; activeThreadId?: string | null }) {
  // Switching places animates: the schedule changes inside a view transition, where a run both places
  // share moves to its new spot, the others fade out or in (see .ph-vt in app.css).
  const [projectId, setShown] = useState(placeId);
  useEffect(() => {
    if (placeId !== projectId) animate(() => setShown(placeId));
  }, [placeId, projectId]);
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
  // Today above the now line: what came in. A run with news, into a pinned thread or into the open
  // one as it is; the rest of today's runs folded into "N more".
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const ran = useMemo(() => {
    const shown = atHome ? null : projectId;
    return ranRuns(shown ? automations.filter(a => a.projectId === shown) : automations, sidebar.threads, dayStart, now, turns);
  }, [atHome, projectId, automations, sidebar.threads, dayStart, now, turns]);
  // Which runs show as they are; a change (a report read, a thread opened) plays as a transition too.
  const shownNow = ran.filter(r => r.news || !!r.thread?.isPinned || (!!activeThreadId && r.thread?.id === activeThreadId)).map(r => r.automation.id).join();
  const [shownIds, setShownIds] = useState(shownNow);
  useEffect(() => {
    if (shownNow !== shownIds) animate(() => setShownIds(shownNow));
  }, [shownNow, shownIds]);
  const shownSet = new Set(shownIds.split(","));
  const ranShown = ran.filter(r => shownSet.has(r.automation.id));
  const ranFolded = ran.length - ranShown.length;
  const [ranOpen, setRanOpen] = useState(false);
  // Unfolded, every run in its place by time; folded, only those shown as they are (still by time).
  const ranLines = ranOpen ? ran : ranShown;
  const names = useMemo(() => new Map(sidebar.projects.map(p => [p.id, p.name] as const)), [sidebar.projects]);
  const threadById = useMemo(() => new Map(sidebar.threads.map(t => [t.id, t] as const)), [sidebar.threads]);
  const open: Open = t => navigate.toThread(t.id);
  const sdk = useSdk();
  // A line in the open thread scrolls to what its automation's newest run sent there; with no such
  // message (a script, or older than the last 100 turns bb returns at once) it opens the automation.
  const jump = useCallback(async (a: Automation) => {
    if (!activeThreadId) return;
    const turns = await sdk.threads.events.list({ threadId: activeThreadId, order: "desc", limit: "100", types: ["client/turn/requested"] }).catch(() => []);
    const messageSeq = automationRunSeq(turns, a.id);
    if (messageSeq == null) return openAutomation(a.projectId, a.id);
    // bb's toThread takes messageSeq (typed from SDK 0.6.2xx; this plugin pins 0.6.104).
    (navigate.toThread as (id: string, o: { messageSeq: number }) => void)(activeThreadId, { messageSeq });
  }, [activeThreadId, navigate, sdk]);
  // Two weeks, every day in its place, scrolled rather than folded. While something is dragged over
  // it, "Later…" at the end takes runs to any other date.
  const panelRef = useRef<HTMLDivElement>(null);
  const dragging = useDrag();
  const card = (panelRef.current?.closest(".ph-sidebar") ?? panelRef.current)?.getBoundingClientRect();
  const drag = dragging && dragging.item.kind !== "project" && card && dragging.x >= card.left && dragging.x <= card.right && dragging.y >= card.top && dragging.y <= card.bottom ? dragging : null;
  const days = weekDays(rows, now);
  if (!overview.data && !overview.error) return <div className="ph-schedule-panel"><p className="ph-empty">Loading…</p></div>;
  // In a thread the schedule narrows to that thread: its automations and when each runs next, no
  // calendar. Out of it (a project's or the New thread screen) the whole schedule is back.
  if (activeThreadId) {
    const own = threadAutomations(automations, activeThreadId, now);
    const lastRuns = threadLastRuns(automations, activeThreadId);
    if (!own.length && !lastRuns.length) return null;
    const thread = threadById.get(activeThreadId) ?? null;
    const plan = threadPlan(own, now);
    return (
      <div className="ph-schedule-panel ph-thread-schedule" ref={panelRef}>
        <h3 className="ph-day">Automations</h3>
        <div className="ph-rows">
          {/* What came in, above the now line; the newest run carries the thread's unread mark. */}
          {lastRuns.map((a, i) => (
            <AutomationLine
              key={`${a.id}:ran`}
              row={{ automation: a, thread, news: i === lastRuns.length - 1 }}
              at={a.lastRunAt ?? null}
              past
              inThread
              ranIn={null}
              now={now}
              onOpen={open}
              onJump={a => void jump(a)}
              actions={actions}
            />
          ))}
          {lastRuns.length ? <div className="ph-now-line" aria-label="Now" /> : null}
          {/* Ahead: what runs every day once, then each other run under its day for the week, paused last. */}
          {plan.daily.length ? <h4 className="ph-day">Every day</h4> : null}
          {plan.daily.map(d => (
            <AutomationLine
              key={`${d.automation.id}:daily`}
              row={{ automation: d.automation, thread }}
              at={d.at}
              every={d.every}
              label={formatTime(d.at)}
              past={false}
              inThread
              ranIn={null}
              now={now}
              onOpen={open}
              onJump={a => void jump(a)}
              actions={actions}
            />
          ))}
          {plan.days.map(d => (
            <Fragment key={d.day}>
              <h4 className="ph-day">{formatRunDay(d.day, now)}</h4>
              {d.runs.map(r => (
                <AutomationLine
                  key={`${r.automation.id}:${r.at}`}
                  row={{ automation: r.automation, thread }}
                  at={r.at}
                  rhythm={r.rhythm}
                  label={formatTime(r.at)}
                  past={false}
                  inThread
                  ranIn={null}
                  now={now}
                  onOpen={open}
                  onJump={a => void jump(a)}
                  actions={actions}
                />
              ))}
            </Fragment>
          ))}
          {plan.paused.length ? <h4 className="ph-day">Paused</h4> : null}
          {plan.paused.map(a => (
            <AutomationLine
              key={`${a.id}:paused`}
              row={{ automation: a, thread }}
              at={null}
              past={false}
              inThread
              ranIn={null}
              now={now}
              onOpen={open}
              onJump={x => void jump(x)}
              actions={actions}
            />
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="ph-schedule-panel" ref={panelRef}>
      {rows.length ? (
        days.map(d => (
          <section
            key={d.label}
            className="ph-group ph-day-group"
            data-ph-drop={d.date ? `day:${d.date}` : undefined}
            data-ph-empty={!d.lines.length || undefined}
          >
            {d.num != null ? (
              // Like a calendar's agenda: the date first, the month and weekday small after it.
              <h3 className="ph-day ph-day-cal" data-ph-today={d.today || undefined} data-ph-vt="" style={{ "--ph-vt": `ph-day-${d.date}` } as CSSProperties}>
                <span className="ph-day-num">{d.num}</span>
                {/* Today also says what time it is now. */}
                <span className="ph-day-meta">{d.today ? `${d.meta}, ${formatTime(now)}` : d.meta}</span>
              </h3>
            ) : (
              <h3 className="ph-day">{d.label}</h3>
            )}
            <div className="ph-rows">
              {d.today
                ? ranLines.map(r => (
                    <AutomationLine
                      key={`${r.automation.id}:ran`}
                      row={r}
                      at={r.automation.lastRunAt ?? null}
                      past
                      ranIn={!r.thread && r.automation.lastRunThreadId ? threadById.get(r.automation.lastRunThreadId) ?? null : null}
                      now={now}
                      onOpen={open}
                      actions={actions}
                      project={atHome && r.automation.projectId !== personal?.id ? names.get(r.automation.projectId) : undefined}
                    />
                  ))
                : null}
              {d.today && ranFolded ? (
                <button
                  type="button"
                  className="ph-ran-more"
                  aria-expanded={ranOpen}
                  data-ph-vt=""
                  style={{ "--ph-vt": "ph-ran-more" } as CSSProperties}
                  onClick={() => animate(() => setRanOpen(o => !o))}
                >
                  {ranOpen ? "Show less" : `${ranFolded} more`}
                </button>
              ) : null}
              {/* Now, at the top of today: everything under it is still to come. */}
              {d.today ? <div className="ph-now-line" aria-label="Now" data-ph-vt="" style={{ "--ph-vt": "ph-now" } as CSSProperties} /> : null}
              {drag && d.date && drag.over === `day:${d.date}` && drag.item.kind !== "project" ? <DropPreview day={d.date} item={drag.item} now={now} /> : null}
              {d.lines.map(l => (
                <AutomationLine
                  key={`${l.row.automation.id}:${l.past ? "ran" : "next"}`}
                  row={l.row}
                  at={l.at}
                  every={l.every}
                  past={l.past}
                  ranIn={l.past && !l.row.thread && l.row.automation.lastRunThreadId ? threadById.get(l.row.automation.lastRunThreadId) ?? null : null}
                  now={now}
                  onOpen={open}
                  actions={actions}
                  project={atHome && l.row.automation.projectId !== personal?.id ? names.get(l.row.automation.projectId) : undefined}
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

function Group({ label, hint, count, countTone, action, drop, children }: { label: ReactNode; hint?: string; count: number; countTone?: "warn" | "bad"; action?: ReactNode; drop?: string; children: ReactNode }) {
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

/** "🎬 CREATORS" → emoji and the rest. */
export function splitPlaceName(name: string): { emoji: string | null; text: string } {
  const m = /^(\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*\s*)/u.exec(name);
  return m ? { emoji: m[1].trim(), text: name.slice(m[1].length) } : { emoji: null, text: name };
}

export function useNow(): number {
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
}

/**
 * The place the New thread screen shows, while it is shown (null otherwise): the sidebar follows it,
 * since bb's route does not change when the composer switches projects.
 */
let placeInView: string | null = null;
const placeListeners = new Set<() => void>();
function setPlaceInView(id: string | null) {
  if (placeInView === id) return;
  placeInView = id;
  for (const l of placeListeners) l();
}
/** Switches the New thread screen's place in place; set by the board while it is shown. */
export const placeSwitcher: { current: ((projectId: string) => void) | null } = { current: null };
export function usePlaceInView(): string | null {
  return useSyncExternalStore(
    l => {
      placeListeners.add(l);
      return () => placeListeners.delete(l);
    },
    () => placeInView,
  );
}

/** How a project tile dropped among the tiles moves the project; the sidebar sets it while it is shown. */
export const tileMover: { current: ((projectId: string, before: string | null) => Promise<void>) | null } = { current: null };

/**
 * One drop handler for every surface that shows draggable things (the board and the sidebar): schedule
 * lines move to another day; threads go into the schedule (a snooze), into Pinned at a place, between
 * pins, or out of Pinned; project tiles move among the tiles.
 */
export function useBoardDrop() {
  const sdk = useSdk();
  const createSnooze = useCreateSnooze();
  const reschedule = useReschedule();
  const onDrop = useCallback(
    (drop: Drop) => void handleDrop(drop, { createSnooze, reschedule, threads: sdk.threads }).catch(e => showToast({ text: e instanceof Error ? e.message : String(e) })),
    [createSnooze, reschedule, sdk.threads],
  );
  useDropHandler(onDrop);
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

async function handleDrop({ item, target, element, x, y }: Drop, deps: DropDeps): Promise<void> {
  if (item.kind === "project") {
    if (target !== "tiles") return;
    return tileMover.current?.(item.projectId, tileSlot(element, x, y, item.projectId).before);
  }
  const day = target.startsWith("day:") ? target.slice(4) : null;
  if (item.kind === "line") {
    const a = item.automation;
    if (target === "later") return openReschedule(a);
    if (!day || a.nextRunAt == null) return;
    // A recurring line moves by the days between the run it was dragged from and the day it landed on.
    const delta = dayDelta(item.from ?? a.nextRunAt, atLocal(day, "12:00"));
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

/** Home's Threads tabs: the author's own threads (bb's personal project) or the projects'; the last choice stays. */
type HomeTab = "recent" | "all" | "personal";
// A new key per layout change: Last activity leads by default, then the last choice stays.
const HOME_TAB = "ph-home-tab-3";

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
  useCloseOldScheduleTab();
  useBoardDrop();
  useEffect(() => {
    setPlaceInView(projectId);
    return () => setPlaceInView(null);
  }, [projectId]);
  // The sidebar's own composer handle is not this screen's: it switches places through the board.
  placeSwitcher.current = id => void composer.setSelection({ projectId: id });
  useEffect(() => () => void (placeSwitcher.current = null), []);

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
  const open: Open = t => navigate.toThread(t.id);

  const [homeTab, setHomeTab] = useState<HomeTab>(() => {
    const saved = localStorage.getItem(HOME_TAB);
    return saved === "all" || saved === "personal" ? saved : "recent";
  });
  const chooseHomeTab = (t: HomeTab) => {
    setHomeTab(t);
    localStorage.setItem(HOME_TAB, t);
  };
  // "No project" is bb's personal project: the home of all projects.
  const personal = sidebar.projects.find(p => p.isPersonal) ?? null;
  const atHome = !project || project.isPersonal;
  const goHome = () => {
    if (personal) void composer.setSelection({ projectId: personal.id });
  };
  // Home and project homes are one screen adapting to the selected project: switching the composer's
  // project keeps it mounted, where a route change would tear the page down to bb's skeleton.
  const goProject = (id: string) => void composer.setSelection({ projectId: id });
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
  // The places for the heading's menu: Home, the projects in the thread list's order, the hidden ones.
  const place = (id: string, name: string, href: string) => ({ id, name, href, current: atHome ? id === personal?.id : id === projectId });
  const places = tabs.map(t => place(t.id, t.name, t.href));
  const homeItem = personal ? place(personal.id, "Home", personal.href) : null;
  const hiddenPlaces = more.filter(m => !tabs.some(t => t.id === m.id)).map(m => place(m.id, m.name, m.href));
  const pick = (id: string) => (id === personal?.id ? goHome() : goProject(id));

  // The heading over the composer: the place in view; its name lists the other places to switch to.
  const heading = (
    <div className="ph-heading">
      <h1 className="ph-heading-title">
        <MoreProjects
          projects={[...(homeItem ? [homeItem] : []), ...places, ...hiddenPlaces].filter(p => !p.current).map(p => ({ id: p.id, name: p.name, href: p.href }))}
          onOpen={pick}
          label={atHome ? <span className="ph-project-name">Home</span> : placeName(project?.name ?? "")}
        />
      </h1>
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
  // Tabs: Last activity (at work, news, or a message in the last day), All threads (every unarchived
  // unpinned thread, those living under Scheduled too) and, at home, Personal (home's own threads).
  const allRows = byRecency([...recent, ...(view.quiet ?? []), ...view.resident]);
  const personalRows = overview ? recent.filter(r => r.thread.projectId === personal?.id) : [];
  const recentRows = recent.filter(r => r.working || isLastActivity(r, now));
  const tabNow: HomeTab = !overview && homeTab === "personal" ? "recent" : homeTab;
  const shown = tabNow === "personal" ? personalRows : tabNow === "all" ? allRows : recentRows;
  const tab = (id: HomeTab, text: string, n: number) => (
    <button type="button" className="ph-home-tab" aria-pressed={tabNow === id} onClick={() => chooseHomeTab(id)}>
      {text}
      {n ? <span className="ph-count">{n}</span> : null}
    </button>
  );
  return (
    <div className="ph-board" data-ph-board="" data-ph-home={atHome || undefined}>
      {crumb}
      {headingHolder ? createPortal(heading, headingHolder) : null}
      <DragGhost />
      <PinDropLine />
      <DropToast />
      {sidebar.status === "loading" ? <p className="ph-empty">Loading…</p> : null}
      {/* Under the composer: Pinned in pin order, then every other thread newest first, like a
          messenger; whether a thread runs, has news or waits shows in its row. */}
      <Group label="Pinned" count={view.pinned.length} countTone={view.pinned.length > 4 ? "bad" : view.pinned.length >= 3 ? "warn" : undefined} drop="pinned">
        {rows(view.pinned)}
      </Group>
      {/* The archive is bb's own page, filtered to this project. */}
      <Group
        label={
          <span className="ph-home-tabs">
            {tab("recent", "Last activity", recentRows.length)}
            {tab("all", "All threads", allRows.length)}
            {overview ? tab("personal", "Personal", personalRows.length) : null}
          </span>
        }
        count={0}
        // At home Threads holds only some threads: an unpinned project thread would drop out of sight.
        drop={overview ? undefined : "threads"}
        action={
          <button type="button" className="ph-archived-link" onClick={() => openArchived(overview ? (homeTab === "personal" ? "Personal" : null) : project?.name ?? null)}>
            Archived
            {/* Lucide arrow-up-right: it leads to another page; shown on hover. */}
            <svg className="ph-archived-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M7 7h10v10M7 17 17 7" />
            </svg>
          </button>
        }
      >
        {shown.length ? (
          rows(shown)
        ) : (
          // Pinned and scheduled threads live elsewhere on the screen, so "no other" rather than "none".
          <EmptyNote
            icon={THREADS_ICON}
            text={tabNow === "personal" ? "No threads without a project" : tabNow === "recent" ? "Nothing new in the last day" : overview ? "No threads yet" : view.pinned.length ? "No other threads" : "No threads in this project yet"}
          />
        )}
      </Group>
    </div>
  );
}
