/**
 * Two-finger trackpad swipe right → back, left → forward in the BB window itself (page-script.ts
 * does the same inside browser tabs): a dark arrow slides in from the edge of `area` the swipe comes from (left for
 * back, right for forward); lifting with the arrow fully out calls `onBack` / `onForward`,
 * pulling back cancels. Wheel events are the
 * only signal (a page cannot see fingers lift): the first event of a touch is
 * cancelable, momentum shows as a run of shrinking steps, and silence ends it.
 */
export type Direction = "back" | "forward";

export interface SwipeBackOptions {
  /** The element the swipe must start in; null while the screen has none. */
  area(): Element | null;
  onBack(): void;
  /** Without it, a swipe left is ignored. */
  onForward?(): void;
  /** False when there is nowhere to go that way: the swipe is ignored and no arrow shows. */
  enabled?(direction: Direction): boolean;
  /** Diagnostics: one entry per touch that looked horizontal, and per decision. */
  debug?(entry: Record<string, unknown>): void;
  now?: () => number;
}


const THRESHOLD = 160;
const GAP = 220;
/** A pause this long between wheel events starts a new touch, whatever the events' flags say. */
const NEW_TOUCH_GAP = 120;
/**
 * A cancelable event starts a new touch only after at least this pause. On a real trackpad only
 * the first event of a touch is cancelable; some input paths mark every event cancelable, and a
 * swipe streaming events every few milliseconds must not restart on each of them.
 */
const CANCELABLE_GAP = 90;
const HOLD_GAP = 600;
const DECIDE = 8;
const GLIDE_MIN = 4;
/** Non-growing steps in a row that read as momentum, i.e. the fingers have lifted. */
const GLIDE_RUN = 3;
/** Pulled this far past the threshold, go at once instead of waiting for the lift. */
const FAR = 1.6;
const SIZE = 150;

/** A horizontal scroller under the pointer that can still move this way keeps the swipe. */
function canScrollToward(event: Event, direction: Direction): boolean {
  return event.composedPath().some(node => {
    if (!(node instanceof Element)) return false;
    if (node.scrollWidth <= node.clientWidth + 1) return false;
    if (!/auto|scroll|overlay/.test(getComputedStyle(node).overflowX)) return false;
    return direction === "back" ? node.scrollLeft > 1 : node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
  });
}

const ARROW_BACK = '<path d="M20 12H5M11 5l-7 7 7 7"/>';
const ARROW_FORWARD = '<path d="M4 12h15M13 5l7 7-7 7"/>';

/**
 * Shared by every attached swipe: after one navigates, ignore wheel input for a fixed moment, so
 * the screen it lands on does not take the same gesture's momentum as a new swipe. The window does
 * not stretch while input keeps coming (it used to, and swallowed quick follow-up swipes for
 * seconds); after it, the momentum still is not a new touch, because touches are told apart by the
 * gap since the last wheel event anywhere.
 */
const SETTLE_MS = 350;
const shared = { settling: false, settledAt: 0, lastWheel: 0, gap: 0, event: null as Event | null };

/** For tests: forget a previous swipe's settling state. */
export function resetSwipeBackState(): void {
  shared.settling = false;
  shared.settledAt = 0;
  shared.lastWheel = 0;
  shared.gap = 0;
  shared.event = null;
}

export function attachSwipeBack(doc: Document, opts: SwipeBackOptions): () => void {
  const now = opts.now ?? (() => Date.now());
  let last = 0;
  let x = 0;
  let y = 0;
  let mode: "idle" | "deciding" | "gesture" | "ignored" | "done" = "idle";
  let indicator: HTMLDivElement | null = null;
  let clip: HTMLDivElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let glide = 0;
  let prev = 0;
  let rect: DOMRect | null = null;
  let direction: Direction = "back";
  let peak = 0;
  let firstCancelable = false;
  let firstGap = 0;
  let skipped = 0;
  const log = (entry: Record<string, unknown>) => opts.debug?.({ t: now(), ...entry });
  const describe = (node: EventTarget | null) => {
    if (!(node instanceof Element)) return null;
    const tagged = node.closest("[data-testid]");
    return `${node.tagName.toLowerCase()}${tagged ? ` in ${tagged.getAttribute("data-testid")}` : ""}`;
  };
  /** How far the fingers have moved the way the swipe goes. */
  const distance = () => (direction === "back" ? -x : x);

  // The arrow lives in a box over the swipe area that clips it at the area's edge,
  // the way a browser window's edge hides half of Chrome's arrow.
  const ensureIndicator = () => {
    if (indicator?.isConnected && clip?.isConnected) return indicator;
    clip = doc.createElement("div");
    clip.setAttribute("data-swipe-back-clip", "");
    clip.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;overflow:hidden;";
    const el = doc.createElement("div");
    el.setAttribute("data-swipe-back-indicator", "");
    el.style.cssText =
      "position:absolute;top:50%;box-sizing:border-box;" +
      `width:${SIZE}px;height:${SIZE}px;margin-top:-${SIZE / 2}px;border-radius:50%;display:flex;` +
      "align-items:center;color:#fff;" +
      "transition:opacity .15s,background-color .12s;opacity:0;";
    clip.appendChild(el);
    doc.body.appendChild(clip);
    indicator = el;
    return el;
  };
  const show = (progress: number) => {
    clearTimeout(hideTimer);
    const el = ensureIndicator();
    if (clip && rect) {
      clip.style.left = `${rect.left}px`;
      clip.style.top = `${rect.top}px`;
      clip.style.width = `${rect.width}px`;
      clip.style.height = `${rect.height}px`;
    }
    if (el.dataset.direction !== direction) {
      el.dataset.direction = direction;
      const back = direction === "back";
      el.style.justifyContent = back ? "flex-end" : "flex-start";
      el.style.padding = back ? "0 14px 0 0" : "0 0 0 14px";
      el.innerHTML = `<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${back ? ARROW_BACK : ARROW_FORWARD}</svg>`;
    }
    const p = Math.max(0, Math.min(1, progress));
    const offset = `${-SIZE + p * (SIZE / 2)}px`;
    el.style.left = direction === "back" ? offset : "auto";
    el.style.right = direction === "back" ? "auto" : offset;
    el.style.opacity = String(Math.min(1, p * 2));
    el.style.backgroundColor = p >= 1 ? "rgba(24,24,24,.92)" : "rgba(60,60,60,.55)";
  };
  const hide = (delay: number) => {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      if (indicator) indicator.style.opacity = "0";
    }, delay);
  };
  const release = (by: string) => {
    if (mode !== "gesture") return;
    log({ ev: distance() / THRESHOLD >= 1 ? "go" : "cancel", dir: direction, by, peak: Math.round(peak * 100) / 100, glide });
    if (distance() / THRESHOLD >= 1) {
      mode = "done";
      shared.settling = true;
      shared.settledAt = now();
      hide(200);
      if (direction === "back") opts.onBack();
      else opts.onForward?.();
      return;
    }
    mode = "idle";
    hide(0);
  };
  const onWheel = (event: WheelEvent) => {
    const t = now();
    // Measured once per event, so every attached swipe sees the same gap.
    if (shared.event !== event) {
      shared.event = event;
      shared.gap = t - shared.lastWheel;
      shared.lastWheel = t;
    }
    const sinceAny = shared.gap;
    if (shared.settling) {
      if (t - shared.settledAt < SETTLE_MS) {
        skipped++;
        return;
      }
      shared.settling = false;
      if (skipped) log({ ev: "settled", skipped });
      skipped = 0;
    }
    // The gap since the last wheel event anywhere: a swipe attached by the screen a navigation
    // lands on sees that gesture's momentum as a continuation, not as a new touch.
    const gap = sinceAny;
    const fresh = gap > NEW_TOUCH_GAP || (event.cancelable && gap > CANCELABLE_GAP);
    last = t;
    if (fresh) {
      if (mode === "gesture") release("new-touch");
      x = 0;
      y = 0;
      mode = "deciding";
      glide = 0;
      prev = 0;
      peak = 0;
      firstCancelable = event.cancelable;
      firstGap = gap;
    }
    if (mode !== "deciding" && mode !== "gesture") return;
    x += event.deltaX;
    y += event.deltaY;
    if (mode === "deciding") {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.deltaMode !== 0) {
        if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) log({ ev: "ignored", reason: "modifier-or-mode", deltaMode: event.deltaMode });
        mode = "ignored";
        return;
      }
      if (Math.abs(x) + Math.abs(y) < DECIDE) return;
      // A horizontal swipe: right goes back, left goes forward; vertical scrolling is not a swipe.
      if (Math.abs(y) >= Math.abs(x)) {
        if (Math.abs(x) * 2 >= Math.abs(y)) log({ ev: "ignored", reason: "diagonal", x: Math.round(x), y: Math.round(y) });
        mode = "ignored";
        return;
      }
      direction = x < 0 ? "back" : "forward";
      if (direction === "forward" && !opts.onForward) {
        mode = "ignored";
        return;
      }
      const area = opts.area();
      const target = event.target instanceof Node ? event.target : null;
      const reason = !area
        ? "no-area"
        : !target || !area.contains(target)
          ? "outside-area"
          : canScrollToward(event, direction)
            ? "scroller"
            : opts.enabled?.(direction) === false
              ? "button-off"
              : null;
      if (reason) {
        log({ ev: "ignored", reason, dir: direction, target: describe(event.target), firstCancelable, firstGap: Math.round(firstGap) });
        mode = "ignored";
        return;
      }
      log({ ev: "start", dir: direction, target: describe(event.target), firstCancelable, firstGap: Math.round(firstGap) });
      rect = area!.getBoundingClientRect();
      mode = "gesture";
    }
    const step = Math.abs(event.deltaX);
    // Momentum after the fingers lift: steps stop growing; real trackpads let a little vertical
    // drift through, so only a clearly vertical step breaks the run.
    const straight = Math.abs(event.deltaY) <= Math.max(2, step * 0.35);
    glide = straight && step >= GLIDE_MIN && step <= prev + 1 ? glide + 1 : 0;
    prev = step;
    const progress = distance() / THRESHOLD;
    peak = Math.max(peak, progress);
    show(progress);
    if (progress >= FAR) release("far");
    else if (progress >= 1 && glide >= GLIDE_RUN) release("glide");
  };
  const timer = setInterval(() => {
    if (mode === "gesture" && now() - last > (distance() / THRESHOLD >= 1 ? HOLD_GAP : GAP)) release("quiet");
  }, 50);
  // Not passive, as in browser-gestures: with only passive listeners Chromium may mark no wheel
  // event cancelable, and that flag is the main sign of a new touch. preventDefault is never called.
  doc.addEventListener("wheel", onWheel, { passive: false, capture: true });
  return () => {
    doc.removeEventListener("wheel", onWheel, { capture: true });
    clearInterval(timer);
    clearTimeout(hideTimer);
    clip?.remove();
  };
}
