import { createContext, useContext, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Markdown, UrlLink, experimental_Icon as Icon, experimental_useRpcMutation, useBbNavigate, useComposer, useSdk, useSettings } from "@get-bb/plugin-sdk/app";
import { describeAction, methodsOf, runAction, type Ask } from "./actions";
import { rpcContract } from "./contract";
import { fillThreadDraft } from "./thread-draft";
import { BadgeFrame, CustomWidget } from "./custom";
import { TrendBody, GaugeBody, ChartBody, SegmentedBody, HeatmapBody } from "./kinds/numbers";
import { ProgressBody, QuotaBody, CountdownBody, StepsBody, CalendarBody } from "./kinds/progress";
import { HealthBody, PipelineBody, FindingsBody, BoardBody, LogsBody } from "./kinds/incidents";
import { TimelineBody, TableBody, ImageBody, ChecklistBody, LauncherBody } from "./kinds/content";
import { isSeparator, isStale, rowText, sourceText, updateHint, widgetKey, type Action, type Badge, type Separator, type WidgetView } from "./widget";

/**
 * One widget's plate, as the card, the settings page and the catalog draw it: a header with the title,
 * the time and Refresh, the body by kind, and the source or action error under it.
 */
export type Act = (action: Action, widget: WidgetView, row?: Record<string, unknown>) => Promise<unknown>;

/** An action's `confirm` waiting for the author's answer under the widget it came from. */
export type Question = { key: string; text: string; answer: (ok: boolean) => void };

let surfacesReported = false;

/** The project facts templates can use: id, name, and the host and path of its default checkout. */
async function projectFacts(sdk: unknown, projectId: string, name: string) {
  try {
    const project = (await (sdk as { projects: { get(a: { projectId: string }): Promise<{ sources?: { hostId: string; path: string; isDefault?: boolean }[] }> } }).projects.get({ projectId })) ?? {};
    const source = project.sources?.find(s => s.isDefault) ?? project.sources?.[0];
    return { id: projectId, name, hostId: source?.hostId ?? null, path: source?.path ?? null };
  } catch {
    return { id: projectId, name, hostId: null, path: null };
  }
}

/**
 * What a click on a widget does wherever the widget is drawn: run the action's steps against bb's own
 * surfaces (the composer is the one of the surface: the New thread composer on the project's screen,
 * the thread's composer in its context card), with the templates' scope gathered here. A `confirm` and
 * an error stay under the widget they came from. After a switch's action the widget's producer runs
 * again, so the card shows the state the action left.
 */
export function useWidgetAct(projectId: string | null, projectName: string, onDone?: () => void) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const composer = useComposer();
  // composer.* is the composer of the widget's screen (the New thread draft on the project's screen);
  // composer.fillThreadDraft adds a prompt to another thread's draft instead and opens it, never sending.
  const composerForActions = useMemo(() => {
    const wrapped = Object.create(composer as object) as typeof composer & { fillThreadDraft: (threadId: string, text: string) => Promise<void> };
    Object.defineProperty(wrapped, "fillThreadDraft", { enumerable: true, value: (threadId: string, text: string) => fillThreadDraft(navigate, threadId, text) });
    return wrapped;
  }, [composer, navigate]);
  const reportSurfaces = experimental_useRpcMutation({ contract: rpcContract, method: "reportSurfaces" });
  // Once per app session: tell the server what navigate and composer offer, for `bb widgets actions`.
  useEffect(() => {
    if (surfacesReported) return;
    surfacesReported = true;
    void reportSurfaces
      .mutate({ sdk: methodsOf(sdk, "sdk", 3), navigate: methodsOf(navigate, "navigate", 1), composer: methodsOf(composerForActions, "composer", 1) })
      .catch(() => void (surfacesReported = false));
  }, [sdk, navigate, composerForActions, reportSurfaces]);
  const shell = experimental_useRpcMutation({ contract: rpcContract, method: "shell" });
  const refresh = experimental_useRpcMutation({ contract: rpcContract, method: "refresh" });
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const waiting = useRef<Question["answer"] | null>(null);
  const ask =
    (key: string): Ask =>
    text =>
      new Promise(resolve => {
        // A newer question declines the one still open.
        waiting.current?.(false);
        const answer = (ok: boolean) => {
          if (waiting.current !== answer) return;
          waiting.current = null;
          setQuestion(null);
          resolve(ok);
        };
        waiting.current = answer;
        setQuestion({ key, text, answer });
      });
  const act: Act = async (action, widget, row) => {
    setActionError(null);
    const lines = row ? rowText(row) : [];
    const project = projectId ? await projectFacts(sdk, projectId, projectName) : null;
    const scope = {
      row: row ? { ...row, text: lines.join("\n") } : null,
      widget: { id: widget.id, project: widget.project, title: widget.doc?.title ?? widget.id, updatedAt: widget.updatedAt, error: widget.error },
      value: widget.doc?.kind === "custom" ? widget.doc.data.value : null,
      project,
      source: sourceText({ project: projectName, widget: widget.doc?.title ?? widget.id, updatedAt: widget.updatedAt, row: lines, error: widget.error }),
    };
    let declined = false;
    const asked: Ask = async text => !(declined = !(await ask(widgetKey(widget))(text)));
    try {
      const result = await runAction(action, scope, { sdk, navigate, composer: composerForActions, shell: { run: name => shell.mutate({ project: widget.project, id: widget.id, name }) } }, asked);
      if (declined) return null;
      if (typeof row?.on === "boolean" && widget.refreshable) await refresh.mutate({ project: widget.project, id: widget.id }).catch(() => {});
      onDone?.();
      return result;
    } catch (error) {
      setActionError({ key: widgetKey(widget), message: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  };
  return { act, actionError, question };
}

/** The click handler and the widget a row belongs to, for rows deep in the kind renderers. */
export const ActContext = createContext<{ act: Act; widget: WidgetView } | null>(null);


export type DragHandle = { onPointerDown: (e: React.PointerEvent) => void };

/** The card's display choices (Settings → Project Widgets → Configuration). */
export type Placement = "project" | "thread" | "both";

export function useDisplay(): { placement: Placement } {
  const values = (useSettings().values ?? {}) as Record<string, unknown>;
  const placement = values.placement === "thread" || values.placement === "both" ? values.placement : "project";
  return { placement };
}

/** The sign beside a widget's title, folded or not (see `badgeSchema`). */
function TitleBadge({ badge, title }: { badge: Badge; title: string }) {
  if ("dot" in badge) return <span className="pw-dot pw-badge-dot" data-pw-tone={badge.dot === true ? "info" : badge.dot} aria-hidden />;
  if ("count" in badge) {
    if (badge.count === 0) return null;
    return (
      <span className="pw-badge-count" data-pw-tone={badge.tone}>
        {badge.count > 999 ? "999+" : badge.count}
      </span>
    );
  }
  return <BadgeFrame html={badge.html} title={`${title} badge`} />;
}

/** Whether this widget is folded to its header: this client's view, kept in localStorage, not widget state. */
function useCollapsed(key: string): [boolean, () => void] {
  const storageKey = `project-widgets:collapsed:${key}`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === "1";
    } catch {
      return false;
    }
  });
  const toggle = () =>
    setCollapsed(c => {
      try {
        if (c) localStorage.removeItem(storageKey);
        else localStorage.setItem(storageKey, "1");
      } catch {}
      return !c;
    });
  return [collapsed, toggle];
}

export function WidgetPlate({
  widget,
  now,
  handle,
  dragging,
  style,
  actionError,
  question,
}: {
  widget: WidgetView;
  now: number;
  /** Drag by the header; absent where the plate does not move. */
  handle?: DragHandle;
  dragging?: boolean;
  /** Set by the reorder while a widget is moved. */
  style?: React.CSSProperties;
  actionError?: string | null;
  question?: Question | null;
}) {
  const refresh = experimental_useRpcMutation({ contract: rpcContract, method: "refresh" });
  const busy = widget.running || refresh.isPending;
  const stale = isStale(widget, now);
  const hint = updateHint(widget);
  const [collapsed, toggle] = useCollapsed(widgetKey(widget));
  const title = widget.doc?.title ?? widget.id;
  return (
    <section className="pw-widget" style={style} data-pw-key={widgetKey(widget)} data-pw-dragging={dragging || undefined} data-pw-stale={stale || undefined} data-pw-kind={widget.doc?.kind} data-pw-collapsed={collapsed || undefined}>
      <header className="pw-head" data-pw-handle={handle ? "" : undefined} {...handle}>
        {/* Not a <button>: the header is also the drag handle, and a press on a button never starts a drag. */}
        <span
          className="pw-title"
          role="button"
          tabIndex={0}
          aria-expanded={!collapsed}
          title={collapsed ? `Show ${title}` : `Collapse ${title}`}
          onClick={toggle}
          onKeyDown={e => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggle();
            }
          }}
        >
          <span className="pw-title-text">{title}</span>
          {widget.doc?.badge ? <TitleBadge badge={widget.doc.badge} title={title} /> : null}
        </span>
        {widget.doc?.actions?.map(action => <HeaderAction key={action.label} action={action} />)}
        {widget.header?.refresh !== false && widget.refreshable ? (
          <button
            type="button"
            className="pw-refresh"
            aria-label={`Refresh ${widget.doc?.title ?? widget.id}`}
            title={`Refresh now\n${hint}`}
            data-pw-running={busy || undefined}
            disabled={busy}
            onClick={() => void refresh.mutate({ project: widget.project, id: widget.id }).catch(() => {})}
          >
            <Icon name="RotateCw" fallback="RotateCcw" aria-hidden />
          </button>
        ) : null}
        {widget.header?.time !== false && widget.updatedAt !== null ? (
          <span className="pw-ago" title={hint}>
            {ago(widget.updatedAt, now)}
          </span>
        ) : null}
      </header>
      {collapsed ? null : widget.doc ? <WidgetBody doc={widget.doc} /> : <div className="pw-empty">{busy ? "Loading…" : "No data yet"}</div>}
      {widget.error ? (
        <div className="pw-error" title={widget.error}>
          {widget.error}
        </div>
      ) : null}
      {actionError ? (
        <div className="pw-error" title={actionError}>
          {actionError}
        </div>
      ) : null}
      {question ? <ConfirmBar question={question} /> : null}
    </section>
  );
}

function WidgetBody({ doc }: { doc: NonNullable<WidgetView["doc"]> }): ReactNode {
  const ctx = useContext(ActContext);
  switch (doc.kind) {
    case "status":
      return (
        <ul className="pw-rows">
          {doc.data.items.map((item, i) =>
            isSeparator(item) ? <SeparatorLine key={i} item={item} as="li" /> : item.items?.length ? <StatusGroup key={i} item={item} /> : <StatusRow key={i} item={item} ctx={ctx} />,
          )}
        </ul>
      );
    case "list":
      return (
        <ul className="pw-rows pw-list">
          {doc.data.items.map((item, i) => {
            if (isSeparator(item)) return <SeparatorLine key={i} item={item} as="li" />;
            const title = item.url && !item.action?.steps.some(step => step.call === "shell.run") ? <UrlLink href={item.url}>{item.title}</UrlLink> : item.title;
            const action = item.action ?? (item.url ? openUrlAction(item.url) : undefined);
            return (
              <li key={i} className="pw-item" data-pw-tone={item.tone} {...rowAction(ctx, { ...item, action })}>
                <div className="pw-item-line">
                  {doc.data.favicons && item.url ? <Favicon url={item.url} /> : null}
                  <span className="pw-label">{title}</span>
                  {item.time ? <span className="pw-time">{item.time}</span> : null}
                  <RowEnd item={{ ...item, action }} />
                </div>
                {item.detail ? (
                  <div className="pw-detail" data-pw-quiet={item.quietDetail || undefined}>
                    {item.detail}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      );
    case "kv":
      return (
        <dl className="pw-kv">
          {doc.data.items.map((item, i) =>
            isSeparator(item) ? (
              <SeparatorLine key={i} item={item} />
            ) : (
              <div key={i} className="pw-kv-row" {...rowAction(ctx, item)}>
                <dt>{item.label}</dt>
                <dd>{item.value}</dd>
                <RowEnd item={item} />
              </div>
            ),
          )}
        </dl>
      );
    case "metrics":
      return (
        <div className="pw-metrics">
          {doc.data.items.map((item, i) =>
            isSeparator(item) ? (
              <SeparatorLine key={i} item={item} />
            ) : (
              <div key={i} className="pw-metric" title={item.note} {...rowAction(ctx, item)}>
                <div className="pw-metric-value" data-pw-tone={item.tone}>
                  {item.value}
                </div>
                <div className="pw-metric-label">{item.label}</div>
              </div>
            ),
          )}
        </div>
      );
    case "markdown":
      return <Markdown className="pw-markdown" content={doc.data.text} />;
    case "trend":
      return <TrendBody data={doc.data} />;
    case "gauge":
      return <GaugeBody data={doc.data} />;
    case "chart":
      return <ChartBody data={doc.data} />;
    case "segmented":
      return <SegmentedBody data={doc.data} />;
    case "heatmap":
      return <HeatmapBody data={doc.data} />;
    case "progress":
      return <ProgressBody data={doc.data} />;
    case "quota":
      return <QuotaBody data={doc.data} />;
    case "countdown":
      return <CountdownBody data={doc.data} />;
    case "steps":
      return <StepsBody data={doc.data} />;
    case "calendar":
      return <CalendarBody data={doc.data} />;
    case "health":
      return <HealthBody data={doc.data} />;
    case "pipeline":
      return <PipelineBody data={doc.data} />;
    case "findings":
      return <FindingsBody data={doc.data} />;
    case "board":
      return <BoardBody data={doc.data} />;
    case "logs":
      return <LogsBody data={doc.data} />;
    case "timeline":
      return <TimelineBody data={doc.data} />;
    case "table":
      return <TableBody data={doc.data} />;
    case "image":
      return <ImageBody data={doc.data} />;
    case "checklist":
      return <ChecklistBody data={doc.data} />;
    case "launcher":
      return <LauncherBody data={doc.data} />;
    case "custom":
      return ctx ? <CustomWidget widget={ctx.widget} onAct={action => ctx.act(action, ctx.widget)} /> : null;
  }
}

type StatusItem = { label: string; value?: string; detail?: string; tone?: string; on?: boolean; action?: Action };

function StatusRow({ item, ctx, nested }: { item: StatusItem; ctx: { act: Act; widget: WidgetView } | null; nested?: boolean }) {
  return (
    <li className="pw-row" data-pw-nested={nested || undefined} title={item.detail} {...rowAction(ctx, item)}>
      <span className="pw-dot" data-pw-tone={item.tone ?? "neutral"} aria-hidden />
      <span className="pw-label">{item.label}</span>
      {item.value ? (
        <span className="pw-value" data-pw-tone={item.tone}>
          {item.value}
        </span>
      ) : null}
      <RowEnd item={item} />
    </li>
  );
}

/** A folded group of rows ("7 в порядке"): a click opens it in place. Its rows keep their own actions. */
function StatusGroup({ item }: { item: StatusItem & { items?: StatusItem[] } }) {
  const ctx = useContext(ActContext);
  const [open, setOpen] = useState(false);
  const toggle = () => setOpen(o => !o);
  return (
    <>
      <li
        className="pw-row pw-group"
        role="button"
        tabIndex={0}
        aria-expanded={open}
        title={item.detail}
        onClick={toggle}
        onKeyDown={e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            toggle();
          }
        }}
      >
        <span className="pw-dot" data-pw-tone={item.tone ?? "neutral"} aria-hidden />
        <span className="pw-label">{item.label}</span>
        {item.value ? <span className="pw-value">{item.value}</span> : null}
        <Icon name="ChevronRight" className="pw-chevron" aria-hidden />
      </li>
      {open ? item.items!.map((child, i) => <StatusRow key={i} item={child} ctx={ctx} nested />) : null}
    </>
  );
}

/** Props that make a row with an `action` a button; a row with a switch leaves the click to the switch. */
export function rowAction(ctx: { act: Act; widget: WidgetView } | null, item: Record<string, unknown> & { action?: Action }) {
  if (!item.action || !ctx || typeof item.on === "boolean") return {};
  const action = item.action;
  const run = () => void ctx.act(action, ctx.widget, item).catch(() => {});
  return {
    role: "button",
    tabIndex: 0,
    "data-pw-act": "",
    title: describeAction(action),
    onClick: (e: { target: EventTarget }) => {
      // A link inside the row (a list item's url) keeps its own click.
      if ((e.target as Element).closest?.("a")) return;
      run();
    },
    onKeyDown: (e: ReactKeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        run();
      }
    },
  } as const;
}

/** A list row with a url and no action of its own opens it the way bb opens any link (its in-app browser setting). */
function openUrlAction(url: string): Action {
  return { label: url, steps: [{ call: "navigate.openUrl", args: [url] }] };
}

/** The site's own /favicon.ico, from the site itself; a link glyph when it has none. */
function Favicon({ url }: { url: string }) {
  const [failed, setFailed] = useState(false);
  let src: string | null = null;
  try {
    src = `${new URL(url).origin}/favicon.ico`;
  } catch {}
  if (!src || failed) return <Icon name="Link" className="pw-favicon" aria-hidden />;
  return <img className="pw-favicon" src={src} alt="" aria-hidden onError={() => setFailed(true)} />;
}

export function ActArrow() {
  return <Icon name="ArrowRight" className="pw-act-arrow" aria-hidden />;
}

/** The end of a row: a switch for a row with `on`, an arrow for a row with an action. */
export function RowEnd({ item }: { item: Record<string, unknown> & { on?: boolean; action?: Action } }) {
  if (typeof item.on === "boolean") return <RowSwitch item={item} on={item.on} />;
  return item.action ? <ActArrow /> : null;
}

/** How long a switch keeps showing the state it was turned to after its action, while the new data arrives. */
const SETTLE_MS = 1500;

/**
 * A row's switch. The state is the document's: a click runs the row's action and the card then reruns the
 * producer. Meanwhile the switch shows where it is going, and goes back if the action fails or is declined.
 */
function RowSwitch({ item, on }: { item: Record<string, unknown> & { action?: Action }; on: boolean }) {
  const ctx = useContext(ActContext);
  const [going, setGoing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (going === on) setGoing(null);
  }, [going, on]);
  useEffect(() => {
    if (going === null || busy) return;
    const timer = window.setTimeout(() => setGoing(null), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [going, busy]);
  const action = item.action;
  const shown = going ?? on;
  return (
    <button
      type="button"
      role="switch"
      className="pw-switch"
      aria-checked={shown}
      aria-label={String(item.label ?? item.title ?? "")}
      title={action ? describeAction(action) : undefined}
      data-pw-busy={busy || undefined}
      disabled={!action || !ctx || busy}
      onClick={e => {
        e.stopPropagation();
        if (!action || !ctx) return;
        setBusy(true);
        setGoing(!on);
        ctx
          .act(action, ctx.widget, item)
          .then(
            result => void (result === null && action.confirm && setGoing(null)),
            () => setGoing(null),
          )
          .finally(() => setBusy(false));
      }}
    >
      <span className="pw-switch-knob" aria-hidden />
    </button>
  );
}

/** An action's `confirm`, asked in place under its widget: Enter confirms, Escape declines. */
function ConfirmBar({ question }: { question: Question }) {
  const yes = useRef<HTMLButtonElement>(null);
  useEffect(() => yes.current?.focus(), [question]);
  return (
    <div
      className="pw-confirm"
      role="alertdialog"
      aria-label={question.text}
      onKeyDown={e => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        question.answer(false);
      }}
    >
      <span className="pw-confirm-text">{question.text}</span>
      <button type="button" className="pw-confirm-no" onClick={() => question.answer(false)}>
        Cancel
      </button>
      <button ref={yes} type="button" className="pw-confirm-yes" onClick={() => question.answer(true)}>
        Confirm
      </button>
    </div>
  );
}

function HeaderAction({ action }: { action: Action & { label: string } }) {
  const ctx = useContext(ActContext);
  return (
    <button type="button" className="pw-head-action" title={action.steps.map(st => st.call).join(" → ")} onClick={() => void ctx?.act(action, ctx.widget).catch(() => {})}>
      {action.label}
    </button>
  );
}

export function SeparatorLine({ item, as: Tag = "div" }: { item: Separator; as?: "li" | "div" }) {
  return (
    <Tag className="pw-separator" role="separator">
      {item.label ? <span>{item.label}</span> : null}
    </Tag>
  );
}

/** Where the card and its button go: under the pane's chrome row at its right edge; the button just left of bb's right-panel toggle when that floats over the pane. */
export function useNow(every: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(timer);
  }, [every]);
  return now;
}

export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 10) return "now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
