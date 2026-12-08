import { useContext, type ReactNode } from "react";
import type { z } from "zod";
import "./numbers.css";
import { ActArrow, ActContext, rowAction } from "../plate";
import type { Tone } from "../schema-base";
import { arcPoint, fmt, fraction, gaugeTone, heatGrid, localDay, niceScale, shares, dayNumber } from "./numbers.math";
import type { trendData, gaugeData, chartData, segmentedData, heatmapData } from "./numbers.schema";
import { useTip } from "./tip";

/** Inner width of a plate: the card's 288 px less border and padding. */
const W = 262;

/** Colour of a mark: its tone, else the categorical palette by position. */
const ink = (tone: Tone | undefined, i: number) => (tone ? { "data-pw-tone": tone } : { "data-pw-c": i % 5 });

const path = (pts: [number, number][]) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`).join(" ");

/** A body that is one clickable whole when the document gives it an action. */
function Whole({ className, row, children }: { className: string; row: Record<string, unknown>; children: ReactNode }) {
  const props = rowAction(useContext(ActContext), row);
  return (
    <div className={className} {...props}>
      {children}
      {row.action ? <ActArrow /> : null}
    </div>
  );
}

export function TrendBody({ data }: { data: z.infer<typeof trendData> }) {
  const H = 42;
  const pad = 4;
  const all = [...data.series, ...(data.previous ?? [])];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
  const pts = (a: number[]): [number, number][] => a.map((v, i) => [pad + (i * (W - 2 * pad)) / Math.max(1, a.length - 1), H - 3 - ((v - lo) / (hi - lo)) * (H - 8)]);
  const cur = pts(data.series);
  const last = cur.at(-1)!;
  const tip = useTip();
  // The point under the cursor: its value, and the previous period's at the same place.
  const hover = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const fx = ((e.clientX - box.left) / box.width) * W;
    const i = Math.max(0, Math.min(data.series.length - 1, Math.round(((fx - pad) / (W - 2 * pad)) * (data.series.length - 1))));
    const before = data.previous?.[i];
    tip.show(e, i, {
      title: i === data.series.length - 1 ? data.end : i === 0 ? data.start : undefined,
      rows: [
        { label: "Value", value: fmt(data.series[i]!), ink: data.tone ? { "data-pw-tone": data.tone } : { "data-pw-c": 0 } },
        ...(before !== undefined ? [{ label: "Before", value: fmt(before) }] : []),
      ],
    });
  };
  const at = tip.at === null ? null : cur[tip.at]!;
  const row = { label: data.value, value: [data.delta, data.vs].filter(Boolean).join(" "), action: data.action };
  return (
    <Whole className="pw-trend" row={row}>
      <div className="pw-trend-top">
        <span className="pw-trend-value">{data.value}</span>
        {data.delta ? (
          <span className="pw-delta" data-pw-tone={data.tone}>
            {data.delta}
          </span>
        ) : null}
        {data.vs ? <span className="pw-trend-vs">{data.vs}</span> : null}
      </div>
      <svg className="pw-spark" width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${data.series.length} points, last ${fmt(data.series.at(-1)!)}`} onPointerMove={hover} onPointerLeave={tip.hide}>
        <g className="pw-ink" {...(data.tone ? { "data-pw-tone": data.tone } : { "data-pw-c": 0 })}>
          <path d={`${path(cur)} L${W - pad} ${H} L${pad} ${H} Z`} fill="currentColor" fillOpacity={0.12} />
          {data.previous && data.previous.length > 1 ? <path className="pw-spark-prev" d={path(pts(data.previous))} fill="none" strokeWidth={1.2} strokeDasharray="3 3" /> : null}
          <path d={path(cur)} fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={last[0]} cy={last[1]} r={2.8} fill="currentColor" />
          {at ? (
            <>
              <line className="pw-guide" x1={at[0]} x2={at[0]} y1={0} y2={H} />
              <circle className="pw-focus" cx={at[0]} cy={at[1]} r={3.6} fill="currentColor" />
            </>
          ) : null}
        </g>
      </svg>
      {tip.layer}
      {data.start || data.end ? (
        <div className="pw-axis">
          <span>{data.start}</span>
          <span>{data.end}</span>
        </div>
      ) : null}
    </Whole>
  );
}

export function GaugeBody({ data }: { data: z.infer<typeof gaugeData> }) {
  const min = data.min ?? 0;
  const max = data.max ?? 100;
  const tone = gaugeTone(data);
  const f = fraction(data.value, min, max);
  const arc = "M18 88 A72 72 0 0 1 162 88";
  const ticks = [
    { at: data.warn, tone: "warn" },
    { at: data.bad, tone: "bad" },
  ].filter((t): t is { at: number; tone: string } => t.at !== undefined && t.at > min && t.at < max);
  const shown = `${fmt(data.value)}${data.unit ?? ""}`;
  const row = { label: data.label ?? "", value: shown, action: data.action };
  return (
    <Whole className="pw-gauge" row={row}>
      <svg width="180" height="96" viewBox="0 0 180 96" role="img" aria-label={`${shown} of ${fmt(min)}–${fmt(max)}`}>
        <path className="pw-track-stroke" d={arc} fill="none" strokeWidth={10} strokeLinecap="round" pathLength={100} />
        <path className="pw-ink" data-pw-tone={tone} d={arc} fill="none" stroke="currentColor" strokeWidth={10} strokeLinecap="round" pathLength={100} strokeDasharray={`${(f * 100).toFixed(2)} 200`} />
        {ticks.map(t => {
          const [x1, y1] = arcPoint(90, 88, 72, fraction(t.at, min, max));
          const [x2, y2] = arcPoint(90, 88, 83, fraction(t.at, min, max));
          return (
            <line key={t.tone} className="pw-ink" data-pw-tone={t.tone} x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth={2} strokeLinecap="round">
              <title>{`${t.tone} at ${fmt(t.at)}${data.unit ?? ""}`}</title>
            </line>
          );
        })}
      </svg>
      <div className="pw-gauge-value pw-ink" data-pw-tone={tone}>
        {shown}
      </div>
      {data.label ? <div className="pw-gauge-label">{data.label}</div> : null}
      <div className="pw-gauge-scale">
        <span>{fmt(min)}</span>
        <span>{fmt(max)}</span>
      </div>
    </Whole>
  );
}

export function ChartBody({ data }: { data: z.infer<typeof chartData> }) {
  const H = 84;
  const top = 6;
  const type = data.type ?? "bar";
  const n = Math.max(...data.series.map(s => s.values.length));
  const stacked = type === "bar" && !!data.stacked && data.series.length > 1;
  const at = (s: { values: number[] }, i: number) => s.values[i] ?? 0;
  const sums = Array.from({ length: n }, (_, i) => data.series.reduce((t, s) => t + Math.max(0, at(s, i)), 0));
  const values = data.series.flatMap(s => s.values);
  const ref = data.reference?.value;
  const scale = niceScale(Math.min(...values, ref ?? 0), Math.max(...(stacked ? sums : values), ref ?? 0));
  const y = (v: number) => H - 1 - ((v - scale.lo) / (scale.hi - scale.lo)) * (H - top - 1);
  const grid: number[] = [];
  for (let k = 0; scale.lo + k * scale.step <= scale.hi + 1e-9; k++) grid.push(scale.lo + k * scale.step);
  const slot = W / n;
  const x = (i: number) => (n === 1 ? W / 2 : 3 + (i * (W - 6)) / (n - 1));
  const unit = data.unit ?? "";
  const tip = useTip();
  const tipFor = (i: number) => ({
    title: data.labels?.[i],
    rows: data.series.flatMap((s, k) => (i < s.values.length ? [{ label: s.name, value: `${fmt(at(s, i))}${unit}`, ink: ink(s.tone, k) }] : [])),
  });
  const hovered = tip.at;

  let marks: ReactNode;
  if (type === "bar") {
    const bw = slot * 0.62;
    marks = Array.from({ length: n }, (_, i) => {
      const x0 = i * slot + (slot - bw) / 2;
      const opacity = i === n - 1 ? 1 : 0.75;
      if (stacked) {
        let base = 0;
        return data.series.map((s, k) => {
          const v = Math.max(0, at(s, i));
          const rect = <rect key={`${i}-${k}`} className="pw-ink" {...ink(s.tone, k)} x={x0} y={y(base + v)} width={bw} height={Math.max(0, y(base) - y(base + v))} rx={1.5} fill="currentColor" fillOpacity={opacity} />;
          base += v;
          return rect;
        });
      }
      const w = bw / data.series.length;
      return data.series.map((s, k) => {
        const v = at(s, i);
        return <rect key={`${i}-${k}`} className="pw-ink" {...ink(s.tone, k)} x={x0 + k * w} y={Math.min(y(v), y(0))} width={Math.max(1, w - (data.series.length > 1 ? 1 : 0))} height={Math.abs(y(0) - y(v))} rx={1.5} fill="currentColor" fillOpacity={opacity} />;
      });
    });
  } else {
    // Later series drawn first, so the first series stays on top.
    marks = [...data.series].reverse().map((s, r) => {
      const k = data.series.length - 1 - r;
      const pts = s.values.map((v, i): [number, number] => [x(i), y(v)]);
      return (
        <g key={k} className="pw-ink" {...ink(s.tone, k)}>
          {type === "area" && pts.length > 1 ? <path d={`${path(pts)} L${pts.at(-1)![0]} ${y(0)} L${pts[0]![0]} ${y(0)} Z`} fill="currentColor" fillOpacity={0.2} /> : null}
          <path d={path(pts)} fill="none" stroke="currentColor" strokeWidth={k ? 1.4 : 1.7} strokeLinejoin="round" />
          {type === "line" || pts.length === 1 ? pts.map(([cx, cy], i) => <circle key={i} cx={cx} cy={cy} r={i === hovered ? 3.4 : 1.8} fill="currentColor" />) : null}
          {type === "area" && hovered !== null && pts[hovered] ? <circle cx={pts[hovered]![0]} cy={pts[hovered]![1]} r={3.4} fill="currentColor" /> : null}
        </g>
      );
    });
  }

  const legend = data.series.length > 1 || data.reference?.label;
  return (
    <div className="pw-chart">
      <svg width="100%" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={data.series.map(s => s.name).join(", ")}>
        {grid.map(v => (
          <line key={v} className="pw-grid" x1={0} x2={W} y1={y(v) + 0.5} y2={y(v) + 0.5} strokeDasharray={v === 0 ? undefined : "2 3"} />
        ))}
        <text className="pw-chart-max" x={0} y={y(scale.hi) + 9}>
          {fmt(scale.hi)}
        </text>
        {marks}
        {ref !== undefined ? <line className="pw-chart-ref" x1={0} x2={W} y1={y(ref)} y2={y(ref)} strokeDasharray="4 3" /> : null}
        {type !== "bar" && hovered !== null ? <line className="pw-guide" x1={x(hovered)} x2={x(hovered)} y1={0} y2={H} /> : null}
        {Array.from({ length: n }, (_, i) => (
          <rect
            key={i}
            className="pw-chart-hit"
            data-pw-on={(type === "bar" && i === hovered) || undefined}
            x={type === "bar" ? i * slot : x(i) - slot / 2}
            y={0}
            width={slot}
            height={H}
            onPointerMove={e => tip.show(e, i, tipFor(i))}
            onPointerLeave={tip.hide}
          />
        ))}
      </svg>
      {tip.layer}
      {data.labels?.length ? (
        <div className="pw-axis">
          <span>{data.labels[0]}</span>
          <span>{data.labels.length > 1 ? data.labels.at(-1) : null}</span>
        </div>
      ) : null}
      {legend ? (
        <div className="pw-legend">
          {data.series.map((s, k) => (
            <span key={k}>
              <i className="pw-ink" {...ink(s.tone, k)} />
              {s.name}
            </span>
          ))}
          {data.reference?.label ? <span className="pw-legend-ref">{data.reference.label}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

export function SegmentedBody({ data }: { data: z.infer<typeof segmentedData> }) {
  const ctx = useContext(ActContext);
  const sum = data.items.reduce((s, it) => s + it.value, 0);
  const pct = shares(
    data.items.map(it => it.value),
    data.total,
  );
  const rest = Math.max(0, (data.total ?? 0) - sum);
  const tip = useTip();
  return (
    <div className="pw-segmented">
      <div className="pw-seg" role="img" aria-label={data.items.map((it, i) => `${it.label} ${pct[i]}`).join(", ")}>
        {data.items.map((it, i) =>
          it.value > 0 ? (
            <i
              key={i}
              className="pw-ink"
              {...ink(it.tone, i)}
              style={{ flexGrow: it.value }}
              onPointerMove={e => tip.show(e, i, { rows: [{ label: it.label, value: `${it.display ?? fmt(it.value)} · ${pct[i]}`, ink: ink(it.tone, i) }] })}
              onPointerLeave={tip.hide}
            />
          ) : null,
        )}
        {rest > 0 ? <i className="pw-seg-rest" style={{ flexGrow: rest }} onPointerMove={e => tip.show(e, -1, { rows: [{ label: "Not listed", value: fmt(rest) }] })} onPointerLeave={tip.hide} /> : null}
      </div>
      {tip.layer}
      <ul className="pw-rows">
        {data.items.map((it, i) => (
          <li key={i} className="pw-row" {...rowAction(ctx, { ...it, value: it.display ?? fmt(it.value), note: pct[i] })}>
            <span className="pw-dot pw-ink" {...ink(it.tone, i)} aria-hidden />
            <span className="pw-label">{it.label}</span>
            <span className="pw-value" data-pw-tone={it.tone}>
              {it.display ?? fmt(it.value)}
            </span>
            <span className="pw-pct">{pct[i]}</span>
            {it.action ? <ActArrow /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

const ROWS = ["Mon", "", "Wed", "", "Fri", "", ""];

export function HeatmapBody({ data }: { data: z.infer<typeof heatmapData> }) {
  const grid = heatGrid(data, localDay(new Date()));
  const unit = data.unit ?? "";
  const label = (date: string) => new Date(dayNumber(date) * 86_400_000).toLocaleDateString(undefined, { timeZone: "UTC", weekday: "short", month: "short", day: "numeric", year: "numeric" });
  const weeks = grid.columns.length;
  const tip = useTip<string>();
  return (
    <div className="pw-heatmap" data-pw-tone={data.tone ?? "good"}>
      <div className="pw-heat" data-pw-dense={weeks > 16 || undefined} style={{ gridTemplateColumns: `22px repeat(${weeks}, minmax(0, 1fr))` }}>
        {ROWS.map((name, r) => [
          <div key={`d${r}`} className="pw-heat-day">
            {name}
          </div>,
          ...grid.columns.map(col => {
            const cell = col[r]!;
            return (
              <div
                key={cell.date}
                className="pw-heat-cell"
                data-l={cell.level || undefined}
                data-today={cell.today || undefined}
                data-future={cell.future || undefined}
                onPointerMove={cell.future ? undefined : e => tip.show(e, cell.date, { title: label(cell.date), rows: [{ label: unit || "Count", value: fmt(cell.count) }] })}
                onPointerLeave={tip.hide}
              />
            );
          }),
        ])}
      </div>
      {tip.layer}
      <div className="pw-heat-foot">
        <span>
          <b>{fmt(grid.total)}</b>
          {unit ? ` ${unit}` : " total"}
        </span>
        {grid.streak > 1 ? (
          <span>
            · <b>{grid.streak}</b>-day streak
          </span>
        ) : null}
        <span className="pw-heat-gap" />
        <span className="pw-heat-keys" title="less → more">
          {[0, 1, 2, 3, 4].map(l => (
            <span key={l} className="pw-heat-cell pw-heat-key" data-l={l || undefined} />
          ))}
        </span>
      </div>
    </div>
  );
}
