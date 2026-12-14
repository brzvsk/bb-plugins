import { useState } from "react";
import { experimental_Icon as Icon, experimental_useRpcMutation, experimental_useRpcQuery } from "@get-bb/plugin-sdk/app";
import { BUILT_IN, sampleView } from "./catalog";
import { rpcContract } from "./contract";
import { ActContext, WidgetPlate, useNow } from "./plate";
import { useReorder } from "./reorder";
import { humanDuration, type Producer, type Renderer, type WidgetDoc, type WidgetView } from "./widget";

/**
 * The plugin's settings page, in two tabs. Widgets: one project at a time (a tab per project), each
 * widget drawn as on the card from its latest data, with where the data comes from in plain words;
 * drag to reorder; details open to the producer command and the document. Catalog: the built-in kinds
 * on sample data, and the custom renderers on the sample their author gave.
 */
type SettingsWidget = WidgetView & { key: string; producer: Producer | null };
type Project = { projectId: string; name: string; widgets: SettingsWidget[] };

/** Plates here are previews: a click on an action row does nothing outside the project's card. */
const preview = async () => null;

export function WidgetsSettings() {
  const [tab, setTab] = useState<"widgets" | "catalog">("widgets");
  const overview = experimental_useRpcQuery({ contract: rpcContract, method: "overview", input: null });
  const data = overview.data;
  return (
    <div className="pw-set">
      <div className="pw-tabs" role="tablist">
        {(["widgets", "catalog"] as const).map(t => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
            {t === "widgets" ? "Installed widgets" : "Components gallery"}
          </button>
        ))}
      </div>
      {overview.isLoading ? (
        <div className="pw-set-empty">Loading…</div>
      ) : tab === "widgets" ? (
        <WidgetsTab projects={data?.projects ?? []} />
      ) : (
        <CatalogTab renderers={data?.renderers ?? []} />
      )}
    </div>
  );
}

function WidgetsTab({ projects }: { projects: Project[] }) {
  const [selected, setSelected] = useState<string | null>(null);
  if (!projects.length) {
    return <div className="pw-set-empty">No widgets yet. Ask an agent to add one: the project-widgets skill explains how.</div>;
  }
  const project = projects.find(p => p.projectId === selected) ?? projects[0]!;
  return (
    <>
      <div className="pw-chips" role="tablist" aria-label="Projects">
        {projects.map(p => (
          <button key={p.projectId} type="button" role="tab" aria-selected={p.projectId === project.projectId} onClick={() => setSelected(p.projectId)}>
            {p.name}
            <span className="pw-chip-count">{p.widgets.length}</span>
          </button>
        ))}
      </div>
      <ProjectWidgets key={project.projectId} project={project} />
    </>
  );
}

function ProjectWidgets({ project }: { project: Project }) {
  const setOrder = experimental_useRpcMutation({ contract: rpcContract, method: "setOrder" });
  const now = useNow(30_000);
  const byKey = new Map(project.widgets.map(w => [w.key, w]));
  const reorder = useReorder([...byKey.keys()], keys => void setOrder.mutate({ projectId: project.projectId, keys }).catch(() => {}));
  return (
    <>
      <div className="pw-set-hint">
        Drag to reorder
        <button type="button" className="pw-set-link" onClick={() => void setOrder.mutate({ projectId: project.projectId, keys: [] }).catch(() => {})}>
          Reset order
        </button>
      </div>
      <div ref={reorder.container} className="pw-set-list">
        {reorder.order.map(key => {
          const w = byKey.get(key)!;
          return <WidgetRow key={key} widget={w} now={now} grip={reorder.grip(key, w.doc?.title ?? w.id)} dragging={reorder.dragging === key} style={reorder.itemStyle(key)} />;
        })}
      </div>
    </>
  );
}

function WidgetRow({
  widget,
  now,
  grip,
  dragging,
  style,
}: {
  widget: SettingsWidget;
  now: number;
  grip: ReturnType<ReturnType<typeof useReorder>["grip"]>;
  dragging: boolean;
  style: React.CSSProperties | undefined;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pw-set-item" style={style} data-pw-key={widget.key} data-pw-dragging={dragging || undefined}>
      <span className="pw-set-grip" {...grip}>
        <Icon name="DragDropVertical" aria-hidden />
      </span>
      <div className="pw-set-plate">
        <ActContext.Provider value={{ act: preview, widget }}>
          <WidgetPlate widget={widget} now={now} />
        </ActContext.Provider>
      </div>
      <div className="pw-set-about">
        <div className="pw-set-meta">
          {facts(widget).map(f => (
            <span key={f}>{f}</span>
          ))}
          <button type="button" className="pw-set-link" aria-expanded={open} onClick={() => setOpen(o => !o)}>
            {open ? "Hide" : "Details"}
          </button>
        </div>
        <HeaderSwitches widget={widget} />
        {open ? <Details widget={widget} /> : null}
      </div>
    </div>
  );
}

/** The author's choice of what this widget's header shows; the plate beside updates at once. */
function HeaderSwitches({ widget }: { widget: SettingsWidget }) {
  const setHeader = experimental_useRpcMutation({ contract: rpcContract, method: "setHeader" });
  // A view cached from before headers existed has none: everything shown.
  const header = widget.header ?? { time: true, refresh: true };
  const set = (change: Partial<typeof header>) => void setHeader.mutate({ key: widget.key, ...header, ...change }).catch(() => {});
  return (
    <div className="pw-set-meta pw-set-header">
      <label>
        <input type="checkbox" checked={header.time} onChange={e => set({ time: e.target.checked })} /> Time
      </label>
      {widget.refreshable ? (
        <label>
          <input type="checkbox" checked={header.refresh} onChange={e => set({ refresh: e.target.checked })} /> Refresh button
        </label>
      ) : null}
    </div>
  );
}

function Details({ widget }: { widget: SettingsWidget }) {
  return (
    <div className="pw-set-details">
      <div className="pw-set-label">Widget</div>
      <code>{widget.key}</code>
      {widget.producer ? (
        <>
          <div className="pw-set-label">Script</div>
          <pre>{widget.producer.command}</pre>
          {widget.producer.refreshCommand ? (
            <>
              <div className="pw-set-label">Refresh runs</div>
              <pre>{widget.producer.refreshCommand}</pre>
            </>
          ) : null}
        </>
      ) : null}
      <div className="pw-set-label">Last document</div>
      <pre>{widget.doc ? JSON.stringify(widget.doc, null, 2) : "—"}</pre>
    </div>
  );
}

/** Short facts beside a plate: where its data comes from, how often, when it greys out. */
function facts(widget: SettingsWidget): string[] {
  const p = widget.producer;
  return [
    p ? `Script, every ${humanDuration(p.every)} while on screen` : "Pushed",
    ...(widget.doc?.staleAfter ? [`stale after ${humanDuration(widget.doc.staleAfter)}`] : []),
    ...(widget.project === "*" ? ["all projects"] : []),
  ];
}

function CatalogTab({ renderers }: { renderers: (Renderer & { usedBy: string[] })[] }) {
  const now = useNow(60_000);
  return (
    <>
      <div className="pw-set-hint">The kinds a widget can take. Agents pick one and fill its data.</div>
      {BUILT_IN.map(group => (
        <section key={group.title}>
          <h4 className="pw-set-heading">{group.title}</h4>
          <div className="pw-set-grid">
            {group.samples.map(entry => (
              <CatalogItem key={entry.kind} name={entry.kind} what={entry.what} view={sampleView(entry.kind, entry.doc, now)} now={now} source={JSON.stringify(entry.doc, null, 2)} />
            ))}
          </div>
        </section>
      ))}
      <h4 className="pw-set-heading">Custom</h4>
      {renderers.length ? (
        <div className="pw-set-grid">
        {renderers.map(r => {
          const doc: WidgetDoc = { kind: "custom", title: r.name, data: { renderer: r.name, value: r.sample ?? null } };
          return (
            <CatalogItem
              key={r.name}
              name={r.name}
              what={`${r.description ?? "A custom renderer."}${r.usedBy.length ? ` Used by ${r.usedBy.join(", ")}.` : " Not used yet."}${r.sample === undefined ? " No sample value: register it with --sample to preview here." : ""}`}
              view={sampleView(r.name, doc, now)}
              now={now}
              source={r.html}
            />
          );
        })}
        </div>
      ) : (
        <div className="pw-set-empty">None yet. An agent registers one with `bb widgets renderer set`.</div>
      )}
    </>
  );
}

function CatalogItem({ name, what, view, now, source }: { name: string; what: string; view: WidgetView; now: number; source: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="pw-set-item pw-set-item-catalog">
      <div className="pw-set-plate">
        <ActContext.Provider value={{ act: preview, widget: view }}>
          <WidgetPlate widget={view} now={now} />
        </ActContext.Provider>
      </div>
      <div className="pw-set-about">
        <p>
          <code>{name}</code> · {what}
        </p>
        <button type="button" className="pw-set-link" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open ? "Hide source" : "Source"}
        </button>
        {open ? (
          <div className="pw-set-details">
            <pre>{source}</pre>
          </div>
        ) : null}
      </div>
    </div>
  );
}
