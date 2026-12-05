import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Drag to reorder a vertical list, shared by the card and the settings page. Items carry
 * `data-pw-key`; a grip starts the drag (pointer) or moves an item one step (ArrowUp / ArrowDown).
 * The list shows the new order at once and commits it; the server's order replaces it when it arrives.
 */
export function useReorder(keys: string[], onCommit: (keys: string[]) => void) {
  const container = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<{ key: string; at: number; lineY: number | null } | null>(null);
  const joined = keys.join("\n");
  // The server's order wins once it changes.
  useEffect(() => setLocal(null), [joined]);
  const order = local && local.length === keys.length && local.every(k => keys.includes(k)) ? local : keys;

  const commit = (next: string[]) => {
    if (next.join("\n") === order.join("\n")) return;
    setLocal(next);
    onCommit(next);
  };

  /**
   * Where the pointer would drop the dragged item: the gap between the two items whose middles it is
   * between, counting the dragged one too, so the line always sits in a real gap and never inside the
   * item being moved. `at` is the index in the order without the dragged item; a drop that would leave
   * the item where it is gives no line.
   */
  const target = (key: string, y: number): { at: number; lineY: number | null } => {
    const box = container.current?.getBoundingClientRect();
    const items = [...(container.current?.querySelectorAll<HTMLElement>(":scope [data-pw-key]") ?? [])];
    const rects = items.map(el => el.getBoundingClientRect());
    const from = items.findIndex(el => el.dataset.pwKey === key);
    const gap = Math.max(0, rects.length > 1 ? rects[1]!.top - rects[0]!.bottom : 0);
    const index = rects.filter(r => r.top + r.height / 2 < y).length;
    const at = index > from ? index - 1 : index;
    if (index === from || index === from + 1) return { at: from, lineY: null };
    const y0 = index === 0 ? rects[0]!.top - gap / 2 : index === rects.length ? rects[index - 1]!.bottom + gap / 2 : (rects[index - 1]!.bottom + rects[index]!.top) / 2;
    return { at, lineY: y0 - (box?.top ?? 0) + (container.current?.scrollTop ?? 0) };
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
        const { at } = target(key, ev.clientY);
        const rest = order.filter(k => k !== key);
        commit([...rest.slice(0, at), key, ...rest.slice(at)]);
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
    line: drag && drag.lineY !== null ? <div className="pw-drop-line" style={{ top: drag.lineY }} aria-hidden /> : null,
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
