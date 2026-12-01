import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Automation } from "./contracts";

/**
 * One drag mechanic for Project Home: schedule lines between days, threads into the schedule
 * (snooze), into and out of Pinned and between pins, project cards among themselves. Pointer events,
 * not the browser's own drag and drop: a short move turns a press into a drag, so a click still
 * opens the thread. Drop targets are
 * elements marked `data-ph-drop`; what a drop means is decided by the one handler the board sets.
 */

export type DragItem =
  | { kind: "line"; automation: Automation; label: string }
  | { kind: "thread"; threadId: string; projectId: string; pinned: boolean; label: string }
  | { kind: "project"; projectId: string; label: string };

export interface Drop {
  item: DragItem;
  /** The `data-ph-drop` value under the pointer. */
  target: string;
  /** The target element and the pointer, for positions within it (pin order). */
  element: Element;
  y: number;
}

interface DragState {
  item: DragItem;
  x: number;
  y: number;
  over: string | null;
}

let state: DragState | null = null;
const listeners = new Set<() => void>();
function set(next: DragState | null) {
  state = next;
  for (const l of listeners) l();
}

/** The drag in progress, for views that change while something is dragged. */
export function useDrag(): DragState | null {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

let handler: ((drop: Drop) => void) | null = null;
export function useDropHandler(fn: (drop: Drop) => void) {
  useEffect(() => {
    handler = fn;
    return () => {
      if (handler === fn) handler = null;
    };
  }, [fn]);
}

const THRESHOLD = 5;

/** Call from a source's onPointerDown. Presses on buttons inside it stay clicks. */
export function pressToDrag(e: React.PointerEvent, item: DragItem) {
  if (e.button !== 0 || (e.target as Element).closest("button, input")) return;
  const x0 = e.clientX;
  const y0 = e.clientY;
  let dragging = false;
  let overEl: Element | null = null;

  const mark = (el: Element | null) => {
    if (el === overEl) return;
    overEl?.removeAttribute("data-ph-over");
    overEl = el;
    overEl?.setAttribute("data-ph-over", "");
  };
  const targetAt = (x: number, y: number) => document.elementFromPoint(x, y)?.closest("[data-ph-drop]") ?? null;

  const move = (ev: PointerEvent) => {
    if (!dragging) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < THRESHOLD) return;
      dragging = true;
      document.documentElement.setAttribute("data-ph-dragging", item.kind);
    }
    ev.preventDefault();
    const el = targetAt(ev.clientX, ev.clientY);
    mark(el);
    set({ item, x: ev.clientX, y: ev.clientY, over: el?.getAttribute("data-ph-drop") ?? null });
  };
  const end = (drop: boolean, ev?: PointerEvent) => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("dragstart", nativeDrag, true);
    window.removeEventListener("keydown", key, true);
    document.documentElement.removeAttribute("data-ph-dragging");
    const el = overEl;
    mark(null);
    set(null);
    if (!dragging) return;
    // The click that follows a drag must not open the thread.
    const swallow = (c: MouseEvent) => {
      c.preventDefault();
      c.stopPropagation();
    };
    window.addEventListener("click", swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", swallow, true), 0);
    const target = el?.getAttribute("data-ph-drop");
    if (drop && el && target && ev) handler?.({ item, target, element: el, y: ev.clientY });
  };
  const up = (ev: PointerEvent) => end(true, ev);
  // A link's or a selection's own browser drag would swallow the pointer events.
  const nativeDrag = (ev: DragEvent) => ev.preventDefault();
  const cancel = () => end(false);
  const key = (ev: KeyboardEvent) => {
    if (ev.key !== "Escape" || !dragging) return;
    ev.stopPropagation();
    end(false);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("dragstart", nativeDrag, true);
  window.addEventListener("keydown", key, true);
}

/** The dragged thing's name following the pointer. */
export function DragGhost() {
  const drag = useDrag();
  if (!drag) return null;
  return createPortal(
    <div className="ph-drag-ghost" style={{ left: drag.x + 12, top: drag.y + 8 }}>
      {drag.item.label}
    </div>,
    document.body,
  );
}

interface Toast {
  text: string;
  undo?: () => void;
}
let toast: Toast | null = null;
let toastTimer = 0;
const toastListeners = new Set<() => void>();
export function showToast(next: Toast | null) {
  toast = next;
  clearTimeout(toastTimer);
  if (next) toastTimer = window.setTimeout(() => showToast(null), 6000);
  for (const l of toastListeners) l();
}

/** "Moved to Thu, 10:00 · Undo" after a drop. */
export function DropToast() {
  const current = useSyncExternalStore(
    l => {
      toastListeners.add(l);
      return () => toastListeners.delete(l);
    },
    () => toast,
  );
  if (!current) return null;
  return createPortal(
    <div className="ph-toast" role="status">
      {current.text}
      {current.undo ? (
        <button
          type="button"
          onClick={() => {
            current.undo?.();
            showToast(null);
          }}
        >
          Undo
        </button>
      ) : null}
    </div>,
    document.body,
  );
}
