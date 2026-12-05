import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Drag to reorder a vertical list, shared by the card and the settings page. Items carry
 * `data-pw-key`; a grip starts the drag (pointer) or moves an item one step (ArrowUp / ArrowDown).
 * The list shows the new order at once and commits it; the server's order replaces it when it arrives.
 */
export function useReorder(keys: string[], onCommit: (keys: string[]) => void) {
  const container = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<{ key: string; index: number; lineY: number } | null>(null);
  const joined = keys.join("\n");
  // The server's order wins once it changes.
  useEffect(() => setLocal(null), [joined]);
  const order = local && local.length === keys.length && local.every(k => keys.includes(k)) ? local : keys;

  const commit = (next: string[]) => {
    if (next.join("\n") === order.join("\n")) return;
    setLocal(next);
    onCommit(next);
  };

  /** Where the pointer would drop the dragged item among the others, and the y of the line in the container. */
  const target = (key: string, y: number) => {
    const box = container.current?.getBoundingClientRect();
    const items = [...(container.current?.querySelectorAll<HTMLElement>(":scope [data-pw-key]") ?? [])].filter(el => el.dataset.pwKey !== key);
    const rects = items.map(el => el.getBoundingClientRect());
    const index = rects.filter(r => r.top + r.height / 2 < y).length;
    const before = rects[index - 1];
    const after = rects[index];
    const lineY = (before && after ? (before.bottom + after.top) / 2 : before ? before.bottom + 3 : after ? after.top - 3 : 0) - (box?.top ?? 0);
    return { index, lineY };
  };

  /** A drag starts once the pointer has moved `threshold` px, so a press on a drag area is still a click. */
  const startDrag = (key: string, threshold: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("button, a, input, [data-pw-act]")) return;
    const startY = e.clientY;
    let active = threshold === 0;
    if (active) {
      e.preventDefault();
      e.stopPropagation();
    }
    const move = (ev: PointerEvent) => {
      if (!active && Math.abs(ev.clientY - startY) < threshold) return;
      active = true;
      setDrag({ key, ...target(key, ev.clientY) });
    };
    const end = (ev: PointerEvent | KeyboardEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("keydown", cancel);
      setDrag(null);
      if (active && ev instanceof PointerEvent) {
        const { index } = target(key, ev.clientY);
        const rest = order.filter(k => k !== key);
        commit([...rest.slice(0, index), key, ...rest.slice(index)]);
      }
    };
    const cancel = (ev: KeyboardEvent) => ev.key === "Escape" && end(ev);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("keydown", cancel);
    if (active) setDrag({ key, ...target(key, e.clientY) });
  };

  const stepKey = (key: string) => (e: ReactKeyboardEvent) => {
    const by = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!by) return;
    e.preventDefault();
    const i = order.indexOf(key);
    const j = Math.max(0, Math.min(order.length - 1, i + by));
    if (i === j) return;
    const next = [...order];
    next.splice(i, 1);
    next.splice(j, 0, key);
    commit(next);
  };

  return {
    container,
    order,
    dragging: drag?.key ?? null,
    line: drag ? <div className="pw-drop-line" style={{ top: drag.lineY }} aria-hidden /> : null,
    /** A grip: dragging starts at once; ArrowUp / ArrowDown move one step. */
    grip: (key: string, label: string) => ({
      role: "button" as const,
      tabIndex: 0,
      "aria-label": `Move ${label}: drag, or ArrowUp / ArrowDown`,
      title: "Drag to reorder",
      onPointerDown: startDrag(key, 0),
      onKeyDown: stepKey(key),
      onClick: (e: { stopPropagation(): void }) => e.stopPropagation(),
    }),
    /** A larger area (a widget's header) that drags after a few pixels of movement and stays clickable. */
    handle: (key: string) => ({ onPointerDown: startDrag(key, 4) }),
  };
}
