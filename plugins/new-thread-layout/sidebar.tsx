import { createPortal } from "react-dom";
import { useEffect } from "react";
import {
  experimental_Icon as Icon,
  experimental_ThreadStatusGlyph as StatusGlyph,
  experimental_useRpcMutation,
  experimental_useSidebarThreads,
  useBbNavigate,
  type PluginThreadListProps,
} from "@get-bb/plugin-sdk/app";
import { threadListWriteContract } from "./contracts";
import { DragGhost, DropToast, pressToDrag, tileSlot, useDrag } from "./dnd";
import { moveProject } from "./model";
import { useProjectArrangement } from "./actions";
import { projectTabs } from "./projects";
import { ScheduleList, placeSwitcher, splitPlaceName, tileMover, useBoardDrop, usePlaceInView } from "./board";

/**
 * Project Home's sidebar, in place of bb's thread list (Settings → Appearance → Sidebar): the places
 * as tiles on top, like Arc's pinned apps, and under them the schedule of the place in view. A tile
 * switches the New thread screen to that place; dragged among the others it reorders the projects in
 * the thread list's own order. The threads themselves live on the New thread screen.
 */
/** Opens the nth project in the tiles' order (Home is not counted); set while the sidebar is shown, for ⌘1…⌘9. */
export const placeJump: { current: ((n: number) => boolean) | null } = { current: null };

export function ScheduleSidebar({ activeThreadId, activeProjectId, onNavigate }: PluginThreadListProps) {
  useBoardDrop();
  const sidebar = experimental_useSidebarThreads();
  const navigate = useBbNavigate();
  const personal = sidebar.projects.find(p => p.isPersonal) ?? null;
  // The New thread screen's place while it is shown; on a thread, its project.
  const inView = usePlaceInView();
  const onCompose = !activeThreadId && inView !== null;
  const current = (onCompose ? inView : activeProjectId) ?? personal?.id ?? null;
  const atHome = !current || current === personal?.id;

  const arrangement = useProjectArrangement(current);
  const tabs = projectTabs(sidebar.projects, sidebar.threads, arrangement.order, arrangement.hidden);
  const setPreference = experimental_useRpcMutation({ pluginId: "thread-list", contract: threadListWriteContract, method: "setPreference" });
  tileMover.current = async (id, before) => {
    const order = moveProject(arrangement.order, tabs.map(t => t.id), id, before);
    if (order.join() === arrangement.order.join()) return;
    await setPreference.mutate({ key: "sectionOrder", value: order });
    arrangement.refetch();
  };

  // Switching in place keeps the New thread screen mounted; from anywhere else it opens there.
  const pick = (projectId: string) => {
    if (onCompose && placeSwitcher.current) placeSwitcher.current(projectId);
    else navigate.toCompose({ projectId });
    onNavigate();
  };

  const order = tabs.map(t => t.id);
  placeJump.current = n => {
    const id = order[n - 1];
    if (!id) return false;
    pick(id);
    return true;
  };
  useEffect(() => () => void (placeJump.current = null), []);

  const drag = useDrag();
  const dragged = drag?.item.kind === "project" ? drag.item.projectId : null;
  const tile = (id: string, name: string, href: string, opts: { home?: boolean; news?: boolean; running?: boolean }) => {
    const { emoji, text } = splitPlaceName(name);
    const isCurrent = opts.home ? atHome : id === current;
    return (
      <a
        key={id}
        className={opts.home ? "ph-tile ph-tile-home" : "ph-tile"}
        href={href}
        title={opts.home ? "Home" : text}
        aria-label={opts.home ? "Home" : text}
        aria-current={isCurrent ? "page" : undefined}
        draggable={false}
        data-ph-tile-id={opts.home ? undefined : id}
        data-ph-dragged={dragged === id || undefined}
        onPointerDown={opts.home ? undefined : e => pressToDrag(e, { kind: "project", projectId: id, label: name })}
        onClick={e => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          pick(id);
        }}
      >
        {opts.home ? <Icon name="Home" className="ph-tile-icon" aria-hidden /> : <span className="ph-tile-emoji">{emoji ?? text.slice(0, 1)}</span>}
        <span className="ph-tile-name">{opts.home ? "Home" : text}</span>
        {/* An agent at work in the project: bb's running glyph, in the other corner so the unread dot stays visible. */}
        {opts.running ? (
          <span className="ph-tile-running">
            <StatusGlyph indicator="runtime" />
          </span>
        ) : null}
        {/* Something unread or waiting for you in the project: bb's own unread dot. */}
        {opts.news ? (
          <span className="ph-tile-badge">
            <StatusGlyph indicator="unread-success" />
          </span>
        ) : null}
      </a>
    );
  };

  return (
    <div className="ph-sidebar">
      <nav className="ph-tiles" aria-label="Projects" data-ph-drop="tiles">
        {personal ? tile(personal.id, "Home", personal.href, { home: true }) : null}
        {tabs.map(t => tile(t.id, t.name, t.href, { news: t.unread || t.attention, running: t.running }))}
      </nav>
      <ScheduleList projectId={current} />
      <TileDropLine />
      <DragGhost />
      <DropToast />
    </div>
  );
}

/** The gap a dragged tile would land in, as a line. */
function TileDropLine() {
  const drag = useDrag();
  if (!drag || drag.item.kind !== "project" || drag.over !== "tiles") return null;
  const grid = document.querySelector("[data-ph-drop=tiles]");
  if (!grid) return null;
  const { line } = tileSlot(grid, drag.x, drag.y, drag.item.projectId);
  if (!line) return null;
  return createPortal(<div className="ph-tile-drop-line" style={{ left: line.left, top: line.top, height: line.height }} />, document.body);
}
