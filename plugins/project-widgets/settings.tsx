import { useState } from "react";
import { experimental_Icon as Icon, experimental_useRpcMutation, experimental_useRpcQuery } from "@get-bb/plugin-sdk/app";
import { rpcContract } from "./contract";
import type { Producer, Renderer, WidgetView } from "./widget";

/**
 * The plugin's settings page: per project, the widgets its card shows in the card's order, where each
 * one's data comes from (a script and its schedule, or pushes), when it last came and its last error;
 * the order is the author's to change. Each widget opens to its producer command and its last document;
 * the custom renderers are listed below with their HTML.
 */
type SettingsWidget = WidgetView & { key: string; producer: Producer | null };

export function WidgetsSettings() {
  const overview = experimental_useRpcQuery({ contract: rpcContract, method: "overview", input: null });
  if (overview.isLoading) return <div className="pw-set-empty">Loading…</div>;
  const data = overview.data;
  if (!data || (!data.projects.length && !data.renderers.length)) {
    return <div className="pw-set-empty">No widgets yet. Agents add them with `bb widgets push` or `bb widgets producer`; see the project-widgets skill.</div>;
  }
  return (
    <div className="pw-set">
      {data.projects.map(project => (
        <ProjectWidgets key={project.projectId} projectId={project.projectId} name={project.name} widgets={project.widgets} />
      ))}
      {data.renderers.length ? (
        <section className="pw-set-project">
          <h4>Custom renderers</h4>
          {data.renderers.map(r => (
            <RendererRow key={r.name} renderer={r} />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function ProjectWidgets({ projectId, name, widgets }: { projectId: string; name: string; widgets: SettingsWidget[] }) {
  const setOrder = experimental_useRpcMutation({ contract: rpcContract, method: "setOrder" });
  const keys = widgets.map(w => w.key);
  const move = (index: number, by: number) => {
    const next = [...keys];
    const [key] = next.splice(index, 1);
    next.splice(index + by, 0, key!);
    void setOrder.mutate({ projectId, keys: next }).catch(() => {});
  };
  return (
    <section className="pw-set-project">
      <h4>
        {name}
        <button type="button" className="pw-set-link" title="Back to the order the widgets set themselves" onClick={() => void setOrder.mutate({ projectId, keys: [] }).catch(() => {})}>
          Reset order
        </button>
      </h4>
      {widgets.map((w, i) => (
        <WidgetRow key={w.key} widget={w} first={i === 0} last={i === widgets.length - 1} onMove={by => move(i, by)} />
      ))}
    </section>
  );
}

function WidgetRow({ widget, first, last, onMove }: { widget: SettingsWidget; first: boolean; last: boolean; onMove: (by: number) => void }) {
  const [open, setOpen] = useState(false);
  const refresh = experimental_useRpcMutation({ contract: rpcContract, method: "refresh" });
  const doc = widget.doc;
  const kind = doc?.kind === "custom" ? `custom · ${doc.data.renderer}` : (doc?.kind ?? "no data");
  return (
    <div className="pw-set-widget" data-pw-open={open || undefined}>
      <div className="pw-set-row">
        <span className="pw-set-move">
          <button type="button" aria-label="Move up" disabled={first} onClick={() => onMove(-1)}>
            <Icon name="ChevronUp" aria-hidden />
          </button>
          <button type="button" aria-label="Move down" disabled={last} onClick={() => onMove(1)}>
            <Icon name="ChevronDown" aria-hidden />
          </button>
        </span>
        <button type="button" className="pw-set-name" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <Icon name="ChevronRight" className="pw-chevron" aria-hidden />
          <span className="pw-set-title">{doc?.title ?? widget.id}</span>
          <span className="pw-set-meta">
            {kind} · {source(widget.producer)}
            {widget.project === "*" ? " · all projects" : ""}
          </span>
        </button>
        <span className="pw-set-meta" title={widget.updatedAt ? new Date(widget.updatedAt).toLocaleString() : undefined}>
          {widget.updatedAt ? new Date(widget.updatedAt).toLocaleString(undefined, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "never"}
        </span>
        {widget.producer ? (
          <button
            type="button"
            className="pw-refresh"
            aria-label={`Refresh ${doc?.title ?? widget.id}`}
            data-pw-running={widget.running || refresh.isPending || undefined}
            disabled={widget.running || refresh.isPending}
            onClick={() => void refresh.mutate({ project: widget.project, id: widget.id }).catch(() => {})}
          >
            <Icon name="RotateCw" fallback="RotateCcw" aria-hidden />
          </button>
        ) : null}
      </div>
      {widget.error ? <div className="pw-error pw-set-indent">{widget.error}</div> : null}
      {open ? (
        <div className="pw-set-details pw-set-indent">
          <div className="pw-set-label">id</div>
          <code>{widget.key}</code>
          {widget.producer ? (
            <>
              <div className="pw-set-label">Script</div>
              <pre>{widget.producer.command}</pre>
              {widget.producer.refreshCommand ? (
                <>
                  <div className="pw-set-label">Refresh script</div>
                  <pre>{widget.producer.refreshCommand}</pre>
                </>
              ) : null}
            </>
          ) : (
            <>
              <div className="pw-set-label">Source</div>
              <div>Pushed: `bb widgets push`, HTTP `/push` or an agent's project_widget_set.</div>
            </>
          )}
          <div className="pw-set-label">Last document</div>
          <pre>{doc ? JSON.stringify(doc, null, 2) : "—"}</pre>
        </div>
      ) : null}
    </div>
  );
}

function RendererRow({ renderer }: { renderer: Renderer & { usedBy: string[] } }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pw-set-widget">
      <div className="pw-set-row">
        <button type="button" className="pw-set-name" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          <Icon name="ChevronRight" className="pw-chevron" aria-hidden />
          <span className="pw-set-title">{renderer.name}</span>
          <span className="pw-set-meta">
            {renderer.description ? `${renderer.description} · ` : ""}
            {(renderer.html.length / 1024).toFixed(1)} KB · {renderer.usedBy.length ? renderer.usedBy.join(", ") : "unused"}
          </span>
        </button>
      </div>
      {open ? (
        <div className="pw-set-details pw-set-indent">
          <pre>{renderer.html}</pre>
        </div>
      ) : null}
    </div>
  );
}

function source(producer: Producer | null): string {
  if (!producer) return "push";
  const every = producer.every >= 3600 && producer.every % 3600 === 0 ? `${producer.every / 3600} h` : producer.every >= 60 ? `${Math.round(producer.every / 60)} min` : `${producer.every} s`;
  return `script every ${every}${producer.when === "watched" ? " while on screen" : ""}`;
}
