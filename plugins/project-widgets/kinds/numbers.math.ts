import type { Tone } from "../schema-base";

/** Pure helpers of the numbers kinds: scales, thresholds, shares and day math. */

/** A rounded-up step from 1, 2, 2.5, 3, 4, 5, 6, 8 × 10^k. */
export function niceStep(raw: number): number {
  if (!(raw > 0)) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const m = [1, 2, 2.5, 3, 4, 5, 6, 8, 10].find(c => f <= c + 1e-9) ?? 10;
  return Number((m * pow).toPrecision(12));
}

/** A y scale over [lo, hi] (zero always included) cut into `ticks` equal steps that read well. */
export function niceScale(lo: number, hi: number, ticks = 3): { lo: number; hi: number; step: number } {
  const a = Math.min(0, lo);
  const b = Math.max(0, hi);
  if (a === b) return { lo: 0, hi: ticks, step: 1 };
  const step = niceStep((b - a) / ticks);
  const clean = (v: number) => Number(v.toPrecision(12));
  return { lo: clean(Math.floor(a / step + 1e-9) * step), hi: clean(Math.ceil(b / step - 1e-9) * step), step };
}

/** A number as a short label: thousands separators, at most two decimals. */
export function fmt(v: number): string {
  return v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 });
}

/** Where a value sits between min and max, clamped to 0..1. */
export function fraction(value: number, min: number, max: number): number {
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** A gauge's tone: the given one, else from the thresholds and which end is healthy. */
export function gaugeTone(d: { value: number; warn?: number; bad?: number; better?: "high" | "low"; tone?: Tone }): Tone {
  if (d.tone) return d.tone;
  if (d.warn === undefined && d.bad === undefined) return "info";
  const better = d.better ?? (d.warn !== undefined && d.bad !== undefined && d.warn > d.bad ? "high" : "low");
  const past = (t: number | undefined) => t !== undefined && (better === "high" ? d.value <= t : d.value >= t);
  return past(d.bad) ? "bad" : past(d.warn) ? "warn" : "good";
}

/** A point on a half circle: fraction 0 at the left end, 1 at the right, over the top. */
export function arcPoint(cx: number, cy: number, r: number, f: number): [number, number] {
  const a = Math.PI * (1 - f);
  return [cx + r * Math.cos(a), cy - r * Math.sin(a)];
}

/** Each part's share of the whole in percent, as it reads: "96.2%", "<0.1%". */
export function shares(values: number[], total?: number): string[] {
  const whole = Math.max(total ?? 0, values.reduce((s, v) => s + v, 0));
  return values.map(v => {
    if (!whole) return "0%";
    const p = (v / whole) * 100;
    if (p > 0 && p < 0.1) return "<0.1%";
    return `${p.toFixed(p >= 99.95 || p === 0 ? 0 : 1)}%`;
  });
}

/** Days since 1970-01-01 for a `YYYY-MM-DD` string; day math stays in whole days, free of time zones. */
export function dayNumber(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Math.round(Date.UTC(y!, m! - 1, d!) / 86_400_000);
}

export function dayString(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

/** The local calendar day of a moment, as a day number. */
export function localDay(at: Date): number {
  return Math.round(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / 86_400_000);
}

/** Monday 0 … Sunday 6. 1970-01-01 was a Thursday. */
export const weekday = (n: number) => (n + 3) % 7;

export type HeatCell = { date: string; count: number; level: 0 | 1 | 2 | 3 | 4; future: boolean; today: boolean };

/**
 * The heatmap's grid: columns of weeks Monday to Sunday, the last one holding `end`; days after it
 * are `future`. Levels split the busiest day's count in four. The streak counts days with activity
 * back from `end`, or from the day before when `end` itself has none yet.
 */
export function heatGrid(
  input: { days: Record<string, number> | { date: string; count: number }[]; end?: string; weeks?: number },
  today: number,
): { columns: HeatCell[][]; total: number; streak: number; max: number } {
  const counts = new Map<number, number>();
  const entries = Array.isArray(input.days) ? input.days.map(d => [d.date, d.count] as const) : Object.entries(input.days);
  for (const [date, count] of entries) {
    const n = dayNumber(date);
    counts.set(n, (counts.get(n) ?? 0) + count);
  }
  const end = input.end ? dayNumber(input.end) : today;
  const earliest = counts.size ? Math.min(...counts.keys()) : end;
  const lastMonday = end - weekday(end);
  const span = Math.floor((lastMonday - (earliest - weekday(earliest))) / 7) + 1;
  const weeks = input.weeks ?? Math.min(26, Math.max(12, span));
  const first = lastMonday - (weeks - 1) * 7;

  let total = 0;
  let max = 0;
  for (const [n, c] of counts) {
    if (n < first || n > end) continue;
    total += c;
    max = Math.max(max, c);
  }
  const level = (c: number): HeatCell["level"] => (c <= 0 || !max ? 0 : (Math.min(4, Math.max(1, Math.ceil((c / max) * 4))) as HeatCell["level"]));
  const columns: HeatCell[][] = [];
  for (let w = 0; w < weeks; w++) {
    const column: HeatCell[] = [];
    for (let d = 0; d < 7; d++) {
      const n = first + w * 7 + d;
      const count = counts.get(n) ?? 0;
      column.push({ date: dayString(n), count, level: level(count), future: n > end, today: n === today });
    }
    columns.push(column);
  }

  let streak = 0;
  let n = (counts.get(end) ?? 0) > 0 ? end : end - 1;
  while ((counts.get(n) ?? 0) > 0) {
    streak++;
    n--;
  }
  return { columns, total, streak, max };
}
