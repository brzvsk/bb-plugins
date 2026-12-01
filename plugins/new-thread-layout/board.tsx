import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import { formatArchivedDay, formatNextRun, formatRunDay, formatStamp, formatTime, readDraft } from "./format";
import { buildBoard, buildOverview, DONE_WINDOW_MS, residentThreadIds, scheduleDays, WORKING, type BoardRow, type BoardThread, type ScheduledRow } from "./model";
import { useAuthorTurns, usePreviews, type Preview } from "./previews";
import { HomeLink, frameOf, useChromeRowPlacement, useComposeTopBar } from "./crumb";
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

/** A group's rows read up from the composer: its first (newest, most urgent) row goes to the bottom. */
function up<T>(rows: readonly T[]): T[] {
  return [...rows].reverse();
}

/** The scrolling page around the board (bb's `@container/page`). */
function scrollerOf(el: HTMLElement | null): HTMLElement | null {
  for (let s = el?.parentElement ?? null; s; s = s.parentElement) {
    const overflow = getComputedStyle(s).overflowY;
    if (overflow === "auto" || overflow === "scroll") return s;
  }
  return null;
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
  const meta = row.childrenRunning ? `${row.childrenRunning} child thread${row.childrenRunning === 1 ? "" : "s"} running` : "";
  return (
    <ThreadRowActions thread={t} keys={actionKeys}>
    <a
      className="ph-row"
      href={t.href}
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

/** Archived rows grouped under day headings, oldest first: the list reads up from the composer. */
function byDay(rows: readonly BoardRow[], now: number): [string, BoardRow[]][] {
  const groups = new Map<string, BoardRow[]>();
  for (const r of [...rows].reverse()) {
    const day = formatArchivedDay(r.thread.archivedAt ?? r.thread.updatedAt, now);
    const list = groups.get(day) ?? [];
    list.push(r);
    groups.set(day, list);
  }
  return [...groups.entries()];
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
  // Under a day heading the line needs only the time; under Paused and New, none (New lines show their state).
  const when = !dayShown || paused || a.nextRunAt == null || a.nextRunAt < now ? null : formatTime(a.nextRunAt);
  const t = row.thread as PluginSidebarThread | null;
  const where = t ? t.displayTitle : "new thread";
  // Quiet unless its thread has something unread; then bb's own unread dot replaces the clock.
  // Several automations can share a thread; only the line that carries its news lights up.
  const unread = !!row.news && !!t?.isUnread;
  const busy = actions.pending.has(a.id);
  // The schedule line is where its thread's work shows: bb's loader while a run or the thread's
  // agent works, ahead of the unread dot.
  const working = running || (!!row.news && !!t && WORKING.has(t.runtimeStatus));
  // Calendar-like: the time on the left, where bb's loader or unread dot shows when the line has news;
  // no automation icon. Pin and the rest are hover actions on the right.
  const body = (
    <>
      <span className="ph-auto-when">
        {working ? (
          <StatusGlyph indicator="runtime" />
        ) : unread ? (
          <StatusGlyph indicator={t!.indicator === "unread-error" ? "unread-error" : "unread-success"} />
        ) : when ? (
          when
        ) : null}
      </span>
      <span className="ph-auto-text">
        <span className="ph-auto-name">{a.name}</span>
        {/* At home the project leads the second line, before the thread the run writes into. */}
        {project || where !== a.name ? (
          <span className="ph-auto-where">
            {[project, where !== a.name ? where : null].filter(Boolean).join(" · ")}
          </span>
        ) : null}
      </span>
    </>
  );
  const title = `${a.name} · runs in ${t ? t.displayTitle : "a new thread"}`;
  return (
    <div className="ph-row-wrap">
      {t ? (
        <a
          className="ph-row ph-auto-row"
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

/** The schedule's earlier home, a side-panel tab: closed if bb restored one (see useScheduleCard). */
const OLD_SCHEDULE_TAB_ID = "schedule";
const PLUGIN_ID = "new-thread-layout";
/** Whether the schedule card shows, as the author left it; shown by default. */
const SCHEDULE_HIDDEN = "ph-schedule-card-hidden";

// Lucide archive; bb's icon set has none.
const ARCHIVE_ICON = (
  <>
    <rect width="20" height="5" x="2" y="3" rx="1" />
    <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4" />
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
 * The top of the column: the threads above Pinned (Idle, or home's other groups) and Last week, as
 * two tabs on one line; Last week takes their place. Escape or the first tab goes back.
 */
function RestTabs({ label, count, lastWeek, onLastWeek, done, doneCount, children }: {
  label: string;
  count: number;
  lastWeek: boolean;
  onLastWeek: (open: boolean) => void;
  done: ReactNode[];
  doneCount: number;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!lastWeek) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && onLastWeek(false);
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [lastWeek, onLastWeek]);
  return (
    <section className="ph-group ph-rest">
      <div className="ph-tabs">
        <button type="button" aria-pressed={!lastWeek} className="ph-group-title ph-tab" onClick={() => onLastWeek(false)}>
          {label}{count ? <> <span className="ph-count">{count}</span></> : null}
        </button>
        <button type="button" aria-pressed={lastWeek} className="ph-group-title ph-tab" onClick={() => onLastWeek(!lastWeek)}>
          Last week{doneCount ? <> <span className="ph-count">{doneCount}</span></> : null}
        </button>
      </div>
      {lastWeek ? <div className="ph-rows">{doneCount ? done : <EmptyNote icon={ARCHIVE_ICON} text="Nothing archived this week" />}</div> : children}
    </section>
  );
}

/** bb's show/hide right panel button (⌘J / Ctrl+J), the same on the closed screen and in the panel's header. */
const PANEL_TOGGLE = 'button[aria-keyshortcuts="Meta+J"], button[aria-keyshortcuts="Control+J"]';

/** bb's classes for title-bar controls (its CSS has them with and without the -webkit- prefix). */
const NO_DRAG = "[app-region:no-drag] [-webkit-app-region:no-drag]";

interface ToggleSpot {
  /** bb's toggle button classes, for the same look and hover. */
  className: string;
  top: number;
  /** Left edge of the toggle's button group (Maximize + toggle when the panel is open). */
  groupLeft: number;
  size: number;
}

/**
 * Where bb's right-panel toggle is. Its corner is a slot bb reserves for its own buttons (on the
 * desktop window, under the title bar's layers), so the schedule button is not put inside it: it is
 * drawn on top of the page, just left of that group, following it as the panel opens and closes.
 */
function usePanelToggleSpot(): ToggleSpot | null {
  const [spot, setSpot] = useState<ToggleSpot | null>(null);
  useEffect(() => {
    let frame = 0;
    let until = 0;
    const measure = () => {
      frame = 0;
      const toggle = document.querySelector<HTMLElement>(PANEL_TOGGLE);
      const rect = toggle?.getBoundingClientRect();
      const next =
        toggle && rect && rect.width
          ? {
              className: toggle.className,
              top: Math.round(rect.top),
              groupLeft: Math.round(Math.min(rect.left, ...Array.from(toggle.parentElement?.children ?? []).filter(e => e.tagName === "BUTTON").map(e => e.getBoundingClientRect().left))),
              size: Math.round(rect.height),
            }
          : null;
      setSpot(prev =>
        prev && next && prev.className === next.className && prev.top === next.top && prev.groupLeft === next.groupLeft && prev.size === next.size ? prev : next,
      );
      // Keep following for a moment: the panel slides open and closed.
      if (performance.now() < until) frame = requestAnimationFrame(measure);
    };
    const follow = () => {
      until = performance.now() + 500;
      if (!frame) frame = requestAnimationFrame(measure);
    };
    follow();
    const observer = new MutationObserver(follow);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "style", "class"] });
    window.addEventListener("resize", follow);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", follow);
      cancelAnimationFrame(frame);
    };
  }, []);
  return spot;
}

/** The schedule's button left of bb's right-panel toggle: opens Scheduled in the panel, or hides it. */
function ScheduleButton({ shown, news, onToggle }: { shown: boolean; news: number; onToggle: () => void }) {
  const spot = usePanelToggleSpot();
  if (!spot) return null;
  const label = shown ? "Hide the schedule" : news ? `Show the schedule: ${news} new` : "Show the schedule";
  return createPortal(
    <button
      type="button"
      className={`${spot.className} ${NO_DRAG} ph-schedule-button`}
      style={{ top: spot.top, left: spot.groupLeft - 4 - spot.size, width: spot.size, height: spot.size }}
      aria-label={label}
      title={label}
      aria-pressed={shown}
      onClick={onToggle}
    >
      <Icon name="Clock" aria-hidden />
      {news && !shown ? <span className="ph-schedule-news" aria-hidden /> : null}
    </button>,
    document.body,
  );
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
 * Scheduled as a week: news first, then each day's runs, then paused automations. Follows the
 * composer's project; at home, every project's.
 */
function ScheduleList({ projectId }: { projectId: string | null }) {
  const sidebar = experimental_useSidebarThreads();
  const navigate = useBbNavigate();
  const now = useNow();
  const overview = experimental_useRpcQuery({ pluginId: "automations", contract: automationsContract, method: "automations_overview", input: null });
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
  const days = scheduleDays(rows, now, formatRunDay);
  // The coming week shows; later runs and paused automations wait behind "Show N more".
  const [more, setMore] = useState(false);
  const hidden = days.filter(d => d.later).reduce((n, d) => n + d.rows.length, 0);
  const shownDays = more ? days : days.filter(d => !d.later);
  if (!overview.data && !overview.error) return <div className="ph-schedule-panel"><p className="ph-empty">Loading…</p></div>;
  return (
    <div className="ph-schedule-panel">
      {days.length ? (
        shownDays.map(d => (
          <section key={d.label} className="ph-group">
            <h3 className="ph-day" data-ph-news={d.label === "New" || undefined}>{d.label}</h3>
            <div className="ph-rows">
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
      {hidden ? (
        <button type="button" className="ph-schedule-more" onClick={() => setMore(m => !m)}>
          {more ? "Show less" : `Show ${hidden} more`}
        </button>
      ) : null}
    </div>
  );
}

/** "+" at the end of home's project row: the projects hidden in the thread list, like its "More". */
function MoreProjects({ projects, onOpen }: { projects: { id: string; name: string; href: string }[]; onOpen: (id: string) => void }) {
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
      <button type="button" className="ph-project-tab ph-more-button" aria-label="More projects" title="More projects" aria-expanded={open} onClick={() => setOpen(o => !o)}>
        <Icon name="Plus" className="ph-more-icon" aria-hidden />
      </button>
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
function useComposerFooterHolder(frame: Element | null): HTMLElement | null {
  const [holder, setHolder] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!frame) return;
    const el = document.createElement("div");
    el.className = "ph-projects-holder";
    const place = () => {
      const picker = frame.querySelector('[data-testid="root-compose-compact-composer"] [data-promptbox-project-control]');
      if (picker && picker.nextElementSibling !== el) picker.after(el);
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


function Group({ label, hint, count, countTone, children }: { label: string; hint?: string; count: number; countTone?: "warn" | "bad"; children: ReactNode }) {
  if (!count) return null;
  return (
    <section className="ph-group">
      <h3 className="ph-group-title">
        {label}
        {hint ? <span className="ph-group-hint"> — {hint}</span> : null} <span className="ph-count" data-ph-tone={countTone}>{count}</span>
      </h3>
      <div className="ph-rows">{children}</div>
    </section>
  );
}

/** Last week stays open between project homes and back from a thread; a reload starts closed. */
let lastWeekOpen = false;
function useLastWeek(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(lastWeekOpen);
  const set = useCallback((next: boolean) => {
    lastWeekOpen = next;
    setOpen(next);
  }, []);
  return [open, set];
}

/**
 * The schedule's side-panel tab: whether it shows, a toggle, and opening it once for the author the
 * first time the home is shown. After that bb keeps the panel as they leave it.
 */
function useScheduleCard(): { shown: boolean; toggle: () => void } {
  const [shown, setShown] = useState(() => !localStorage.getItem(SCHEDULE_HIDDEN));
  // The schedule used to be a side-panel tab; close one bb restored from then.
  const panel = experimental_useAppPanel();
  const tabs = experimental_usePanelTabs();
  useEffect(() => {
    for (const t of tabs.tabs) {
      if (t.detail.kind === "plugin" && t.detail.pluginId === PLUGIN_ID && t.detail.tab.id === OLD_SCHEDULE_TAB_ID) panel.closeTab(t.key);
    }
  }, [tabs, panel]);
  const toggle = useCallback(() => {
    setShown(prev => {
      if (prev) localStorage.setItem(SCHEDULE_HIDDEN, "1");
      else localStorage.removeItem(SCHEDULE_HIDDEN);
      return !prev;
    });
  }, []);
  return { shown, toggle };
}

/**
 * The schedule floating at the top right of the New thread screen's main area, like a thread's
 * context card but borderless, over the page (the lists and composer stay put); it scrolls on its own.
 */
function ScheduleCard({ projectId }: { projectId: string | null }) {
  const [box, setBox] = useState<{ top: number; right: number; bottom: number; composerTop: number | null } | null>(null);
  useEffect(() => {
    let frame = 0;
    let until = 0;
    const measure = () => {
      frame = 0;
      const main = document.querySelector('[data-panel-id="root-compose-main-panel"]');
      const r = main?.getBoundingClientRect();
      // It ends above the composer, which stays usable under the lists it covers.
      const composer = document.querySelector('[data-testid="root-compose-compact-composer"]')?.getBoundingClientRect();
      const next =
        r && r.width
          ? {
              top: Math.round(r.top),
              right: Math.round(window.innerWidth - r.right),
              bottom: Math.round(window.innerHeight - r.bottom),
              composerTop: composer && composer.height ? Math.round(composer.top) : null,
            }
          : null;
      setBox(prev =>
        prev && next && prev.top === next.top && prev.right === next.right && prev.bottom === next.bottom && prev.composerTop === next.composerTop ? prev : next,
      );
      if (performance.now() < until) frame = requestAnimationFrame(measure);
    };
    const follow = () => {
      until = performance.now() + 500;
      if (!frame) frame = requestAnimationFrame(measure);
    };
    follow();
    const observer = new MutationObserver(follow);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
    window.addEventListener("resize", follow);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", follow);
      cancelAnimationFrame(frame);
    };
  }, []);
  if (!box) return null;
  return createPortal(
    <div
      className="ph-schedule-card"
      style={{ top: `calc(${box.top}px + var(--bb-app-chrome-row-height, 2.5rem) + 0.75rem)`, right: box.right + 12, maxHeight:
          box.composerTop !== null
            ? `calc(${box.composerTop - box.top - 12}px - var(--bb-app-chrome-row-height, 2.5rem) - 0.75rem)`
            : `calc(100vh - ${box.top + box.bottom}px - var(--bb-app-chrome-row-height, 2.5rem) - 1.5rem)`,
      }}
    >
      <ScheduleList projectId={projectId} />
    </div>,
    document.body,
  );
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

function WideProjectBoard({ projectId: routeProjectId }: PluginHomepageSectionProps) {
  // The slot's projectId is null on the plain compose route; the composer's selected project is the one in view.
  const composer = useComposer();
  const projectId = routeProjectId ?? composer.selection?.projectId ?? null;
  const sidebar = experimental_useSidebarThreads({ experimental_lifecycles: ["active", "archived"] });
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
  const [lastWeek, setLastWeek] = useLastWeek();
  const scheduleCard = useScheduleCard();
  // The list reads up from the composer, so a screen opens scrolled to the bottom: on arrival, on
  // another project, and when Last week opens or closes; older rows are a scroll up.
  const boardRef = useRef<HTMLDivElement>(null);
  const loaded = sidebar.status === "ready";
  useLayoutEffect(() => {
    const scroller = scrollerOf(boardRef.current);
    if (!scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
    // Second lines arrive a moment later and grow the rows.
    const frame = requestAnimationFrame(() => (scroller.scrollTop = scroller.scrollHeight));
    const late = setTimeout(() => (scroller.scrollTop = scroller.scrollHeight), 400);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(late);
    };
  }, [projectId, lastWeek, loaded]);

  // Page archived threads back until the Recently done window is covered.
  const archived = sidebar.experimental_archived;
  const oldestArchived = useMemo(() => {
    let oldest = Infinity;
    for (const t of sidebar.threads) if (t.isArchived && t.archivedAt !== null && t.archivedAt < oldest) oldest = t.archivedAt;
    return oldest;
  }, [sidebar.threads]);
  useEffect(() => {
    if (!archived || archived.status !== "ready" || !archived.hasNextPage || archived.isFetchingNextPage || archived.isFetchNextPageError) return;
    if (oldestArchived < now - DONE_WINDOW_MS) return;
    void archived.fetchNextPage();
  }, [archived, oldestArchived, now]);

  // Every automation with its project: home's schedule and which threads automations drive.
  const allAutomations = experimental_useRpcQuery({
    pluginId: "automations",
    contract: automationsContract,
    method: "automations_overview",
    input: null,
  });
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
  const tabs = useMemo(
    () => (atHome ? projectTabs(sidebar.projects, sidebar.threads, arrangement.order, arrangement.hidden) : []),
    [atHome, sidebar.projects, sidebar.threads, arrangement.order, arrangement.hidden],
  );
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
  const previewTargets = useMemo(
    () =>
      board
        ? [
            ...(overview ? [...overview.pinned, ...overview.needsYou, ...overview.running, ...overview.recent] : []),
            ...board.pinned,
            ...board.running,
            ...board.inProgress,
            ...(lastWeek ? (overview ? overview.done : board.done) : []),
          ].map(r => ({ id: r.thread.id, updatedAt: r.thread.updatedAt, live: r.working }))
        : [],
    [board, lastWeek, overview],
  );
  const previews = usePreviews(sdk.threads, previewTargets);

  // A thread unarchived from Last week opens right away: bringing it back means going back to it,
  // and in the lists it would be one more row to find.
  const archivedShown = useRef<ReadonlySet<string>>(new Set());
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const back = lastWeek ? sidebar.threads.find(t => archivedShown.current.has(t.id) && !t.isArchived) : undefined;
    archivedShown.current = lastWeek ? new Set((overview ? overview.done : board?.done ?? []).map(r => r.thread.id)) : new Set();
    if (!back) return;
    setLastWeek(false);
    openRef.current(back as PluginSidebarThread);
  }, [sidebar.threads, lastWeek, overview, board, setLastWeek]);

  useEffect(() => {
    const frame = frameOf(topBar);
    if (!frame) return;
    if (atHome) frame.setAttribute("data-ph-home", "");
    else frame.removeAttribute("data-ph-home");
    return () => frame.removeAttribute("data-ph-home");
  }, [topBar, atHome]);

  // At home the projects sit right above the composer, within thumb's reach of a new message.
  const tabsHolder = useComposerFooterHolder(atHome ? frameOf(topBar) : null);
  const more = useMemo(
    () => (atHome ? hiddenProjects(sidebar.projects, arrangement.hidden) : []),
    [atHome, sidebar.projects, arrangement.hidden],
  );
  const projectTabsRow =
    atHome && tabs.length && tabsHolder
      ? createPortal(
            <span className="ph-projects" role="navigation" aria-label="Projects">
              <span className="ph-projects-scroll">
              <a className="ph-project-tab" href={personal?.href ?? "/"} aria-current="page" title="Home: every project at once, threads without a project" onClick={e => plainClick(e) && e.preventDefault()}>
                <Icon name="Home" className="ph-project-home" aria-hidden />
                <span className="ph-project-name">Home</span>
              </a>
              {tabs.map(tab => (
                <a
                  key={tab.id}
                  className="ph-project-tab"
                  href={tab.href}
                  data-ph-unread={tab.unread || undefined}
                  data-ph-attention={tab.attention || undefined}
                  title={[tab.name, tab.attention ? "needs you" : null, tab.running ? "working" : null, tab.unread ? "unread" : null].filter(Boolean).join(" · ")}
                  onClick={e => {
                    if (!plainClick(e)) return;
                    e.preventDefault();
                    goProject(tab.id);
                  }}
                >
                  {(() => {
                    // A leading emoji stays out of the shimmer, which would paint it as a grey box.
                    const m = /^(\p{Extended_Pictographic}[\p{Extended_Pictographic}\u200d\ufe0f]*\s*)/u.exec(tab.name);
                    return (
                      <>
                        {m ? <span className="ph-project-emoji">{m[1].trim()}</span> : null}
                        <span className="ph-project-name">{m ? tab.name.slice(m[1].length) : tab.name}</span>
                      </>
                    );
                  })()}
                </a>
              ))}
              </span>
              <MoreProjects projects={more} onOpen={goProject} />
            </span>,
          tabsHolder,
        )
      : null;

  const crumb = topBar
    ? createPortal(
        <span className="ph-crumb-row">
          <HomeLink current={atHome} onHome={goHome} />

          {project && !atHome ? (
            <a
              className="ph-crumb ph-crumb-link"
              href={project.href}
              title={`Open ${project.name}`}
              onClick={e => {
                if (!plainClick(e)) return;
                e.preventDefault();
                goProject(project.id);
              }}
            >
              <span className="ph-crumb-name">{project.name}</span>
            </a>
          ) : null}
        </span>,
        topBar,
      )
    : null;

  if (!projectId || !board) return crumb;
  const doneCount = (overview ? overview.done : board.done).length;
  const done = byDay(overview ? overview.done : board.done, now).flatMap(([day, rows]) => [
    <div key={`day-${day}`} className="ph-day">{day}</div>,
    ...rows.map(r => (
      <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} project={overview ? projectLabel(r.thread.projectId) : undefined} />
    )),
  ]);
  const empty =
    !board.pinned.length && !board.running.length && !board.inProgress.length && !board.scheduled.length && !board.done.length &&
    !(overview && (overview.pinned.length || overview.needsYou.length || overview.running.length || overview.recent.length || overview.scheduled.length));
  return (
    <div className="ph-board" data-ph-board="" ref={boardRef}>
      {crumb}
      {projectTabsRow}
      <ScheduleButton
        shown={scheduleCard.shown}
        news={(overview ? overview.scheduled : board.scheduled).filter(r => r.news).length}
        onToggle={scheduleCard.toggle}
      />
      {scheduleCard.shown ? <ScheduleCard projectId={projectId} /> : null}
      {sidebar.status === "loading" ? <p className="ph-empty">Loading…</p> : null}
      {sidebar.status === "ready" && empty ? <p className="ph-empty">Nothing in progress here yet.</p> : null}
      {/* Read from the composer up: Running nearest, Pinned above it, the rest on top; newest at the bottom of each group. */}
      {overview ? (
        <>
          <RestTabs
            label="Recent"
            count={overview.recent.length + board.running.length + board.inProgress.length}
            lastWeek={lastWeek}
            onLastWeek={setLastWeek}
            done={done}
            doneCount={doneCount}
          >
            <Group label="Without a project" count={board.running.length + board.inProgress.length}>
              {up([...board.running, ...board.inProgress]).map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} />)}
            </Group>
            <Group label="Continue where you left off" count={overview.recent.length}>
              {up(overview.recent).map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} project={projectLabel(r.thread.projectId)} />)}
            </Group>
          </RestTabs>
          {/* Pins are what you work on right now: a few is focus, many is a warning. */}
          <Group
            label="Pinned"
            hint="focused on now"
            count={overview.pinned.length}
            countTone={overview.pinned.length > 4 ? "bad" : overview.pinned.length >= 3 ? "warn" : undefined}
          >
            {overview.pinned.map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} project={projectLabel(r.thread.projectId)} />)}
          </Group>
          {/* Threads asking for the author stay in view whatever the top shows, right above the running work. */}
          <Group label="Waiting for you" count={overview.needsYou.length}>
            {up(overview.needsYou).map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} project={projectLabel(r.thread.projectId)} />)}
          </Group>
          <Group label="Running now" count={overview.running.length}>
            {up(overview.running).map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} project={projectLabel(r.thread.projectId)} />)}
          </Group>
        </>
      ) : (
        <>
          <RestTabs label="Idle" count={board.inProgress.length} lastWeek={lastWeek} onLastWeek={setLastWeek} done={done} doneCount={doneCount}>
            {board.inProgress.length ? (
              <div className="ph-rows">
                {up(board.inProgress).map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} />)}
              </div>
            ) : null}
          </RestTabs>
          <Group label="Pinned" count={board.pinned.length}>
            {board.pinned.map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} />)}
          </Group>
          <Group label="Running" count={board.running.length}>
            {up(board.running).map(r => <Row key={r.thread.id} row={r} preview={previews.get(r.thread.id)} now={now} onOpen={open} actionKeys={actionKeys} />)}
          </Group>
        </>
      )}
    </div>
  );
}
