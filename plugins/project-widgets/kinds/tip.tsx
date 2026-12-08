import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { createPortal } from "react-dom";

/** What a chart's hover card says: a heading (the point's label) and one row per value. */
export interface TipContent {
  title?: string;
  rows: { label: string; value: string; ink?: Record<string, unknown> }[];
}

/**
 * A hover card that follows the cursor and shows at once, unlike the browser's delayed title. A
 * mark calls `show` on pointer move with what to say, the chart calls `hide` on leave and renders
 * `layer`; `at` names the hovered thing so a chart can highlight it.
 */
export function useTip<K = number>() {
  const [tip, setTip] = useState<{ x: number; y: number; at: K; content: TipContent } | null>(null);
  return {
    at: tip?.at ?? null,
    show: (e: PointerEvent, at: K, content: TipContent) => setTip({ x: e.clientX, y: e.clientY, at, content }),
    hide: () => setTip(null),
    layer: tip ? createPortal(<TipCard x={tip.x} y={tip.y} content={tip.content} />, document.body) : null,
  };
}

const GAP = 14;

function TipCard({ x, y, content }: { x: number; y: number; content: TipContent }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x + GAP, top: y + GAP });
  // Right and below the cursor; flipped to the other side at the window's edge.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setPos({
      left: x + GAP + width > window.innerWidth - 4 ? x - GAP - width : x + GAP,
      top: y + GAP + height > window.innerHeight - 4 ? y - GAP - height : y + GAP,
    });
  }, [x, y, content]);
  return (
    <div ref={ref} className="pw-tip" role="tooltip" style={{ transform: `translate(${pos.left}px, ${pos.top}px)` }}>
      {content.title ? <div className="pw-tip-title">{content.title}</div> : null}
      {content.rows.map((r, i) => (
        <div key={i} className="pw-tip-row">
          {r.ink ? <i className="pw-ink" {...r.ink} /> : null}
          <span className="pw-tip-label">{r.label}</span>
          <b className="pw-tip-value">{r.value}</b>
        </div>
      ))}
    </div>
  );
}
