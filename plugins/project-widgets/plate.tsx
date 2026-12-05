import { createContext, useContext, useEffect, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { Markdown, experimental_Icon as Icon, experimental_useRpcMutation, useSettings } from "@get-bb/plugin-sdk/app";
import { describeAction } from "./actions";
import { rpcContract } from "./contract";
import { CustomWidget } from "./custom";
import { isSeparator, isStale, updateHint, widgetKey, type Action, type Separator, type WidgetView } from "./widget";

/**
 * One widget's plate, as the card, the settings page and the catalog draw it: a header with the title,
 * the time and Refresh, the body by kind, and the source or action error under it.
 */
export type Act = (action: Action, widget: WidgetView, row?: Record<string, unknown>) => Promise<unknown>;

/** The click handler and the widget a row belongs to, for rows deep in the kind renderers. */
export const ActContext = createContext<{ act: Act; widget: WidgetView } | null>(null);


export type DragHandle = { onPointerDown: (e: React.PointerEvent) => void };

/** The card's display choices (Settings → Project Widgets → Configuration). */
export function useDisplay(): { showTime: boolean; showRefresh: boolean } {
  const values = (useSettings().values ?? {}) as Record<string, unknown>;
  return { showTime: values.showTime !== false, showRefresh: values.showRefresh !== false };
}

export function WidgetPlate({
  widget,
  now,
  handle,
  dragging,
  actionError,
}: {
  widget: WidgetView;
  now: number;
  /** Drag by the header; absent where the plate does not move. */
  handle?: DragHandle;
  dragging?: boolean;
  actionError?: string | null;
}) {
  const refresh = experimental_useRpcMutation({ contract: rpcContract, method: "refresh" });
  const display = useDisplay();
  const busy = widget.running || refresh.isPending;
  const stale = isStale(widget, now);
  const hint = updateHint(widget);
  return (
    <section className="pw-widget" data-pw-key={widgetKey(widget)} data-pw-dragging={dragging || undefined} data-pw-stale={stale || undefined} data-pw-kind={widget.doc?.kind}>
      <header className="pw-head" data-pw-handle={handle ? "" : undefined} {...handle}>
        <span className="pw-title">{widget.doc?.title ?? widget.id}</span>
        {widget.doc?.actions?.map(action => <HeaderAction key={action.label} action={action} />)}
        {display.showRefresh && widget.refreshable ? (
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
        {display.showTime && widget.updatedAt !== null ? (
          <span className="pw-ago" title={hint}>
            {ago(widget.updatedAt, now)}
          </span>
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
