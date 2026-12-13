import { createPortal } from "react-dom";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { experimental_useRpcQuery, experimental_useSidebarThreads, type ExperimentalThreadContextCardProps } from "@get-bb/plugin-sdk/app";
import { WidgetsCard } from "./card";
import { rpcContract } from "./contract";
import { useDisplay, useWidgetAct } from "./plate";

/**
 * The thread's project widgets as their own card right under bb's thread context card, when the
 * placement setting asks for it. bb gives the thread and its project through a context-card section
 * that stays invisible (only an anchor); the card itself is portaled below bb's card, at its width
 * and right edge, and hides whenever bb's card is hidden. A click acts on this thread's surfaces, so
 * composer.* writes into this thread's composer.
 */
const GAP = 8;

type Place = { top: number; right: number; width: number; maxHeight: number };

export function ThreadWidgetsSection({ projectId }: ExperimentalThreadContextCardProps) {
  const inThread = useDisplay().placement !== "project";
  const sidebar = experimental_useSidebarThreads();
  const projectName = sidebar.projects.find(p => p.id === projectId)?.name ?? projectId;
  const query = experimental_useRpcQuery({ contract: rpcContract, method: "widgets", input: { projectId }, enabled: inThread && !!projectId });
  const { act, actionError, question } = useWidgetAct(projectId, projectName);
  const anchor = useRef<HTMLSpanElement>(null);
  const place = usePlaceUnderCard(anchor);
  const widgets = inThread ? (query.data?.widgets ?? []) : [];
  return (
    <span ref={anchor} className="pw-thread-anchor" hidden>
      {widgets.length && place
        ? createPortal(
            <WidgetsCard
              projectId={projectId}
              act={act}
              actionError={actionError}
              question={question}
              widgets={widgets}
              popover={false}
              style={place}
              onClose={() => {}}
            />,
            document.body,
          )
        : null}
    </span>
  );
}

/** Where bb's thread context card is, and room under it; null while bb's card is hidden or gone. */
function usePlaceUnderCard(anchor: React.RefObject<HTMLElement | null>): Place | null {
  const [place, setPlace] = useState<Place | null>(null);
  const measure = useCallback(() => {
    const card = anchor.current?.closest<HTMLElement>("[data-thread-context-card]");
    const box = card && !card.hidden && card.offsetParent !== null ? card.getBoundingClientRect() : null;
    const next = box && box.width > 0 ? { top: box.bottom + GAP, right: window.innerWidth - box.right, width: box.width, maxHeight: window.innerHeight - box.bottom - GAP - 16 } : null;
    setPlace(prev => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
  }, [anchor]);
  useLayoutEffect(() => {
    measure();
    const card = anchor.current?.closest("[data-thread-context-card]");
    const pane = anchor.current?.closest("[data-split-pane-id]");
    // The card's place follows its own size and the pane's (a panel opening beside it); hiding it
    // (`hidden`, or a style bb sets) does not always resize it, so watch those attributes too.
    const resized = new ResizeObserver(measure);
    const changed = new MutationObserver(measure);
    if (card) {
      resized.observe(card);
      changed.observe(card, { attributes: true, attributeFilter: ["hidden", "style", "class"] });
    }
    if (pane) resized.observe(pane);
    window.addEventListener("resize", measure);
    return () => {
      resized.disconnect();
      changed.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, anchor]);
  return place;
}
