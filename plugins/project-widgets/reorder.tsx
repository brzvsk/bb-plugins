import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";

/**
 * Drag to reorder a vertical list, shared by the card and the settings page. Items carry
 * `data-pw-key` and the style `itemStyle(key)` gives them. The lifted item follows the pointer; the
 * others slide aside to open the place it would land in; on release it glides into that place and
 * only then is the new order committed, so nothing jumps. A grip or ArrowUp / ArrowDown on it also
 * move an item one step. The server's order replaces the local one when it arrives.
 */
const SLIDE_MS = 160;

type Drag = {
  key: string;
  /** Index of the lifted item, and of the place it would land in, in the current order. */
  from: number;
  to: number;
  /** How far the lifted item is drawn from its own place. */
  dy: number;
  /** Released: gliding into its place before the order is committed. */
  settling: boolean;
  sizes: number[];
  gap: number;
};

export function useReorder(keys: string[], onCommit: (keys: string[]) => void) {
  const container = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState<string[] | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const joined = keys.join("\n");
  // The server's order wins once it changes.
  useEffect(() => setLocal(null), [joined]);
  const order = local && local.length === keys.length && local.every(k => keys.includes(k)) ? local : keys;

  const commit = (next: string[]) => {
    if (next.join("\n") === order.join("\n")) return;
    setLocal(next);
    onCommit(next);
  };

  /** A drag starts once the pointer has moved `threshold` px, so a press on a drag area is still a click. */
  const startDrag = (key: string, threshold: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest("button, a, input, [data-pw-act]")) return;
    const items = [...(container.current?.querySelectorAll<HTMLElement>(":scope [data-pw-key]") ?? [])];
    const rects = items.map(el => el.getBoundingClientRect());
    const from = items.findIndex(el => el.dataset.pwKey === key);
    if (from < 0) return;
    const sizes = rects.map(r => r.height);
    const gap = Math.max(0, rects.length > 1 ? rects[1]!.top - rects[0]!.bottom : 0);
    const middles = rects.map(r => r.top + r.height / 2);
    const startY = e.clientY;
    // The landing place: going up, the lifted item passes a neighbour once its top edge crosses that
    // neighbour's middle; going down, once its bottom edge does.
    const place = (clientY: number) => {
      const dy = clientY - startY;
      const top = rects[from]!.top + dy;
      const bottom = rects[from]!.bottom + dy;
      const above = middles.filter((m, i) => i < from && top < m).length;
      const below = middles.filter((m, i) => i > from && bottom > m).length;
      return { dy, to: from - above + below };
    };
    // The offset of a place from the item's own, counting the items it passes and the gaps between.
    const slot = (to: number) => {
      const passed = to > from ? sizes.slice(from + 1, to + 1) : sizes.slice(to, from);
      const distance = passed.reduce((sum, h) => sum + h + gap, 0);
      return to > from ? distance : -distance;
    };
    let active = threshold === 0;
    if (active) {
      e.preventDefault();
      e.stopPropagation();
    }
    const move = (ev: PointerEvent) => {
      if (!active && Math.abs(ev.clientY - startY) < threshold) return;
      active = true;
      setDrag({ key, from, sizes, gap, settling: false, ...place(ev.clientY) });
    };
    const end = (ev: PointerEvent | KeyboardEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("keydown", cancel);
      if (!active) return;
      // The release lands on the lifted header; its click must not also fold the widget.
      const swallow = (click: MouseEvent) => click.stopPropagation();
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 0);
      const to = ev instanceof PointerEvent ? place(ev.clientY).to : from;
      setDrag({ key, from, sizes, gap, to, dy: slot(to), settling: true });
      window.setTimeout(() => {
        setDrag(null);
        if (to !== from) {
          const rest = order.filter(k => k !== key);
          commit([...rest.slice(0, to), key, ...rest.slice(to)]);
        }
      }, SLIDE_MS);
    };
    const cancel = (ev: KeyboardEvent) => ev.key === "Escape" && end(ev);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("keydown", cancel);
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

  /** The lifted item follows the pointer (and glides home on release); the items it passes slide aside. */
  const itemStyle = (key: string): CSSProperties | undefined => {
    if (!drag) return undefined;
    const slide = `transform ${SLIDE_MS}ms cubic-bezier(0.2, 0, 0, 1)`;
    if (key === drag.key) return { transform: `translateY(${drag.dy}px)`, transition: drag.settling ? slide : "none", zIndex: 3 };
    const i = order.indexOf(key);
    const shift = drag.sizes[drag.from]! + drag.gap;
    const offset = drag.from < i && i <= drag.to ? -shift : drag.to <= i && i < drag.from ? shift : 0;
    return { transform: `translateY(${offset}px)`, transition: slide };
  };

  return {
    container,
    order,
    /** The lifted item, while it is held. */
    dragging: drag && !drag.settling ? drag.key : null,
    itemStyle,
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
