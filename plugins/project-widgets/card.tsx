import { createPortal } from "react-dom";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  Markdown,
  experimental_Icon as Icon,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  experimental_useSidebarThreads,
  useBbNavigate,
  useComposer,
  useSdk,
  type PluginHomepageSectionProps,
} from "@get-bb/plugin-sdk/app";
import { rpcContract } from "./contract";
import { CustomWidget } from "./custom";
import { useReorder } from "./reorder";
import { describeAction, methodsOf, runAction } from "./actions";
import { isSeparator, isStale, rowText, sourceText, widgetKey, type Action, type Separator, type WidgetView } from "./widget";

/**
 * The project's widgets as a card at the New thread screen's upper right, like bb's thread context
 * card: shown beside the content when the pane is wide enough, pinned or unpinned with a header
 * button, and in a narrow pane (the right panel open, a small window) only as a popover from that
 * button. bb's numbers: a 288px card, and the card layout while the pane minus 312px still fits 760px.
 */
const CARD_ROOM = 312;
const CONTENT_MIN = 760;
/** Below this width the card would cover the centered column, so the column moves aside (bb does the same for threads). */
const ASIDE_BELOW = 1384;
const PINNED_KEY = "project-widgets.pinned";

type Geometry = { top: number; right: number; width: number; button: { left: number; top: number } };

export function WidgetsHost({ projectId: routeProjectId }: PluginHomepageSectionProps) {
  // The slot's projectId is null on the plain compose route; the composer's selection is the project in view.
  const composer = useComposer();
  const sidebar = experimental_useSidebarThreads();
  const personal = sidebar.projects.find(p => p.isPersonal)?.id ?? null;
  const projectId = routeProjectId ?? composer.selection?.projectId ?? personal;

  const query = experimental_useRpcQuery({ contract: rpcContract, method: "widgets", input: { projectId: projectId ?? "" }, enabled: !!projectId });
  const widgets = query.data?.widgets ?? [];

  const anchor = useRef<HTMLSpanElement>(null);
  const { geometry, pane } = usePaneGeometry(anchor);
  const [pinned, setPinned] = usePinned();
  const [popover, setPopover] = useState(false);
  const projectName = sidebar.projects.find(p => p.id === projectId)?.name ?? (projectId === personal ? "Home" : (projectId ?? ""));

  // A click fills this screen's New thread composer; a draft already there stays, the prompt goes under it.
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const reportSurfaces = experimental_useRpcMutation({ contract: rpcContract, method: "reportSurfaces" });
  // Once per app session: tell the server what navigate and composer offer here, for `bb widgets actions`.
  useEffect(() => {
    if (surfacesReported) return;
    surfacesReported = true;
    void reportSurfaces
      .mutate({ sdk: methodsOf(sdk, "sdk", 3), navigate: methodsOf(navigate, "navigate", 1), composer: methodsOf(composer, "composer", 1) })
      .catch(() => void (surfacesReported = false));
  }, [sdk, navigate, composer, reportSurfaces]);
  const [actionError, setActionError] = useState<{ key: string; message: string } | null>(null);

  // A click runs the action's steps against bb's own surfaces; what a template can name is gathered here.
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
    try {
      const result = await runAction(action, scope, { sdk, navigate, composer });
      setPopover(false);
      return result;
    } catch (error) {
      setActionError({ key: widgetKey(widget), message: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  };

  const layout = geometry && geometry.width - CARD_ROOM >= CONTENT_MIN ? "card" : "popover";
  const cardShown = widgets.length > 0 && layout === "card" && pinned;
  useAside(pane, cardShown && !!geometry && geometry.width < ASIDE_BELOW);
  useEffect(() => {
    if (layout === "card") setPopover(false);
  }, [layout]);

  if (!geometry || widgets.length === 0) return <span ref={anchor} hidden />;

  const pressed = layout === "card" ? pinned : popover;
  const label = layout === "card" ? (pinned ? "Unpin project widgets" : "Pin project widgets") : popover ? "Hide project widgets" : "Show project widgets";
  return (
    <span ref={anchor} hidden>
      {createPortal(
        <>
          <button
            type="button"
            className="pw-toggle"
            aria-label={label}
            title={label}
            aria-pressed={pressed}
            style={{ left: geometry.button.left, top: geometry.button.top }}
            onClick={() => (layout === "card" ? setPinned(!pinned) : setPopover(!popover))}
          >
            <Icon name="LayoutList" aria-hidden />
          </button>
          {cardShown || (layout === "popover" && popover) ? (
            <WidgetsCard
              projectId={projectId!}
              act={act}
              actionError={actionError}
              widgets={widgets}
              popover={layout === "popover"}
              style={{ top: geometry.top, right: geometry.right }}
              onClose={() => setPopover(false)}
            />
          ) : null}
        </>,
        document.body,
      )}
    </span>
  );
}

type Act = (action: Action, widget: WidgetView, row?: Record<string, unknown>) => Promise<unknown>;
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
/** The click handler and the widget a row belongs to, for rows deep in the kind renderers. */
const ActContext = createContext<{ act: Act; widget: WidgetView } | null>(null);

function WidgetsCard({
  projectId,
  act,
  actionError,
  widgets,
  popover,
  style,
  onClose,
}: {
  projectId: string;
  act: Act;
  actionError: { key: string; message: string } | null;
  widgets: WidgetView[];
  popover: boolean;
  style: { top: number; right: number };
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!popover) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    const onDown = (e: PointerEvent) => {
      const target = e.target as Element | null;
      if (!ref.current?.contains(target) && !target?.closest(".pw-toggle")) onClose();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [popover, onClose]);
  const now = useNow(widgets.some(w => w.doc?.staleAfter) ? 5000 : 30000);
  const setOrder = experimental_useRpcMutation({ contract: rpcContract, method: "setOrder" });
  const byKey = new Map(widgets.map(w => [widgetKey(w), w]));
  const reorder = useReorder([...byKey.keys()], keys => void setOrder.mutate({ projectId, keys }).catch(() => {}));
  return (
    <div
      ref={el => {
        ref.current = el;
        reorder.container.current = el;
      }}
      className="pw-card"
      data-pw-popover={popover || undefined}
      role="group"
      aria-label="Project widgets"
      style={style}
    >
      {reorder.order.map(key => {
        const w = byKey.get(key)!;
        return (
          <ActContext.Provider key={key} value={{ act, widget: w }}>
            <Widget widget={w} now={now} grip={reorder.grip(key, w.doc?.title ?? w.id)} dragging={reorder.dragging === key} actionError={actionError?.key === key ? actionError.message : null} />
          </ActContext.Provider>
        );
      })}
      {reorder.line}
    </div>
  );
}

function Widget({
  widget,
  now,
  grip,
  dragging,
  actionError,
}: {
  widget: WidgetView;
  now: number;
  grip: ReturnType<ReturnType<typeof useReorder>["grip"]>;
  dragging: boolean;
  actionError: string | null;
}) {
  const refresh = experimental_useRpcMutation({ contract: rpcContract, method: "refresh" });
  const busy = widget.running || refresh.isPending;
  const stale = isStale(widget, now);
  return (
    <section className="pw-widget" data-pw-key={widgetKey(widget)} data-pw-dragging={dragging || undefined} data-pw-stale={stale || undefined} data-pw-kind={widget.doc?.kind}>
      <span className="pw-grip" {...grip}>
        <Icon name="GripVertical" aria-hidden />
      </span>
      <header className="pw-head">
        <span className="pw-title">{widget.doc?.title ?? widget.id}</span>
        {widget.updatedAt !== null ? (
          <span className="pw-ago" title={new Date(widget.updatedAt).toLocaleString()}>
            {ago(widget.updatedAt, now)}
          </span>
        ) : null}
        {widget.doc?.actions?.map(action => <HeaderAction key={action.label} action={action} />)}
        {widget.refreshable ? (
          <button
            type="button"
            className="pw-refresh"
            aria-label={`Refresh ${widget.doc?.title ?? widget.id}`}
            title="Refresh"
            data-pw-running={busy || undefined}
            disabled={busy}
            onClick={() => void refresh.mutate({ project: widget.project, id: widget.id }).catch(() => {})}
          >
            <Icon name="RotateCw" fallback="RotateCcw" aria-hidden />
          </button>
        ) : null}
      </header>
      {widget.doc ? <WidgetBody doc={widget.doc} /> : <div className="pw-empty">{busy ? "Loading…" : "No data yet"}</div>}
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
            const title = item.url ? (
              <a href={item.url} target="_blank" rel="noreferrer">
                {item.title}
              </a>
            ) : (
              item.title
            );
            return (
              <li key={i} className="pw-item" data-pw-tone={item.tone} {...rowAction(ctx, item)}>
                <div className="pw-item-line">
                  <span className="pw-label">{title}</span>
                  {item.time ? <span className="pw-time">{item.time}</span> : null}
                  {item.action ? <ActArrow /> : null}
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
                {item.action ? <ActArrow /> : null}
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
    case "custom":
      return ctx ? <CustomWidget widget={ctx.widget} onAct={action => ctx.act(action, ctx.widget)} /> : null;
  }
}

type StatusItem = { label: string; value?: string; detail?: string; tone?: string; action?: Action };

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
      {item.action ? <ActArrow /> : null}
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

/** Props that make a row with an `action` a button filling the composer. */
function rowAction(ctx: { act: Act; widget: WidgetView } | null, item: Record<string, unknown> & { action?: Action }) {
  if (!item.action || !ctx) return {};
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

function ActArrow() {
  return <Icon name="ArrowRight" className="pw-act-arrow" aria-hidden />;
}

function HeaderAction({ action }: { action: Action & { label: string } }) {
  const ctx = useContext(ActContext);
  return (
    <button type="button" className="pw-head-action" title={action.steps.map(st => st.call).join(" → ")} onClick={() => void ctx?.act(action, ctx.widget).catch(() => {})}>
      {action.label}
    </button>
  );
}

function SeparatorLine({ item, as: Tag = "div" }: { item: Separator; as?: "li" | "div" }) {
  return (
    <Tag className="pw-separator" role="separator">
      {item.label ? <span>{item.label}</span> : null}
    </Tag>
  );
}

/** Where the card and its button go: under the pane's chrome row at its right edge; the button just left of bb's right-panel toggle when that floats over the pane. */
function usePaneGeometry(anchor: React.RefObject<HTMLElement | null>) {
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [pane, setPane] = useState<HTMLElement | null>(null);
  const measure = useCallback(() => {
    const el = anchor.current?.closest<HTMLElement>("[data-split-pane-id]") ?? null;
    setPane(prev => (prev === el ? prev : el));
    if (!el) return setGeometry(null);
    const box = el.getBoundingClientRect();
    const chrome = chromeRowHeight();
    const toggle = [...document.querySelectorAll<HTMLElement>('button[aria-label^="Show right panel"], button[aria-label^="Hide right panel"]')]
      .map(b => b.getBoundingClientRect())
      .find(r => r.width > 0 && r.left >= box.left && r.right <= box.right + 1 && r.top < box.top + chrome);
    const size = 28;
    const button = toggle ? { left: toggle.left - size - 4, top: toggle.top } : { left: box.right - size - 16, top: box.top + (chrome - size) / 2 };
    // 12px under the chrome row, like the card's gap from the pane's right edge (the desktop's frame lip eats a few of the 16).
    const next: Geometry = { top: box.top + chrome + 12, right: window.innerWidth - box.right + 16, width: box.width, button };
    setGeometry(prev => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [anchor]);
  useLayoutEffect(() => {
    measure();
    const el = anchor.current?.closest("[data-split-pane-id]");
    const observer = new ResizeObserver(measure);
    if (el) observer.observe(el);
    window.addEventListener("resize", measure);
    // bb moves its right-panel toggle without resizing the pane (the panel opening over it); look again now and then.
    const timer = window.setInterval(measure, 500);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.clearInterval(timer);
    };
  }, [measure, anchor]);
  return { geometry, pane };
}

/** bb's chrome row height in px; the variable may be in rem, so let the browser resolve it. */
function chromeRowHeight(): number {
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;height:var(--bb-app-chrome-row-height, 48px)";
  document.body.appendChild(probe);
  const height = probe.getBoundingClientRect().height;
  probe.remove();
  return height || 48;
}

/** Moves the centered column aside while the card would cover it. */
function useAside(pane: HTMLElement | null, aside: boolean) {
  useEffect(() => {
    if (!pane || !aside) return;
    pane.setAttribute("data-pw-aside", "");
    return () => pane.removeAttribute("data-pw-aside");
  }, [pane, aside]);
}

function usePinned(): [boolean, (value: boolean) => void] {
  const [pinned, setState] = useState(() => localStorage.getItem(PINNED_KEY) !== "false");
  const set = (value: boolean) => {
    localStorage.setItem(PINNED_KEY, String(value));
    setState(value);
  };
  return [pinned, set];
}

function useNow(every: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), every);
    return () => window.clearInterval(timer);
  }, [every]);
  return now;
}

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 10) return "now";
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}
