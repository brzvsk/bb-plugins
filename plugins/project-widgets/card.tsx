import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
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
import { useReorder } from "./reorder";
import { ActContext, WidgetPlate, useNow, type Act } from "./plate";
import { methodsOf, runAction } from "./actions";
import { rowText, sourceText, widgetKey, type WidgetView } from "./widget";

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
            <WidgetPlate widget={w} now={now} handle={reorder.handle(key)} dragging={reorder.dragging === key} actionError={actionError?.key === key ? actionError.message : null} />
          </ActContext.Provider>
        );
      })}
      {reorder.line}
    </div>
  );
}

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

