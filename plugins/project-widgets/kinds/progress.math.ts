import type { Tone } from "../schema-base";

/** Pure helpers of the progress kinds: fractions, quota thresholds, time spans and month grids. */

/** A number as a short label: thousands separators, at most one decimal (two under 10). */
export function fmt(v: number): string {
  return v.toLocaleString("en-US", { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 });
}

/** `part` of `whole` as 0..1, clamped; 0 for an empty whole. */
export function share(part: number, whole: number): number {
  if (!(whole > 0)) return 0;
  return Math.min(1, Math.max(0, part / whole));
}

/** A progress row's right-hand text: "62%" against 100, "41 / 60" against another total. */
export function progressText(done: number, total: number | undefined): string {
  if (total === undefined || total === 100) return `${Math.round(share(done, 100) * 100)}%`;
  return `${fmt(done)} / ${fmt(total)}`;
}

/** A progress row's tone when the producer gave none: good once complete, info while running. */
export function progressTone(done: number, total = 100): Tone {
  return done >= total ? "good" : "info";
}

const CURRENCY = /^[$€£¥₽₹₩]$/;

/** An amount with its unit: "$462" for a currency sign, "61 GB" otherwise. */
export function withUnit(v: number, unit?: string): string {
  if (!unit) return fmt(v);
  return CURRENCY.test(unit) ? `${unit}${fmt(v)}` : `${fmt(v)} ${unit}`;
}

/** "$462 of $500", "61 of 200 GB": the unit once at the end unless it is a currency sign. */
export function quotaText(used: number, limit: number, unit?: string): string {
  if (unit && !CURRENCY.test(unit)) return `${fmt(used)} of ${fmt(limit)} ${unit}`;
  return `${withUnit(used, unit)} of ${withUnit(limit, unit)}`;
}

/** A quota's tone by threshold (percent of the limit): good under `warnAt`, warn from it, bad from `badAt` (never below `warnAt`). */
export function quotaTone(used: number, limit: number, warnAt = 80, badAt = 90): Tone {
  const pct = limit > 0 ? (used / limit) * 100 : 100;
  if (pct >= Math.max(badAt, warnAt)) return "bad";
  if (pct >= warnAt) return "warn";
  return "good";
}

/** Whole days, hours, minutes and seconds in a span of milliseconds (sign dropped). */
export function splitSpan(ms: number): { days: number; hours: number; minutes: number; seconds: number } {
  const s = Math.floor(Math.abs(ms) / 1000);
  return { days: Math.floor(s / 86400), hours: Math.floor((s % 86400) / 3600), minutes: Math.floor((s % 3600) / 60), seconds: s % 60 };
}

/** A span in the largest units that read naturally: "41 min", "3 h 20 min", "2 days", "under a minute". */
export function spanText(ms: number): string {
  const { days, hours, minutes } = splitSpan(ms);
  if (days >= 2) return `${days} days`;
  if (days === 1) return hours ? `1 day ${hours} h` : "1 day";
  if (hours) return minutes ? `${hours} h ${minutes} min` : `${hours} h`;
  if (minutes) return `${minutes} min`;
  return "under a minute";
}

/** "in 41 min" for a time ahead, "41 min ago" for one behind. */
export function relative(at: number, now: number): string {
  const ms = at - now;
  return ms >= 0 ? `in ${spanText(ms)}` : `${spanText(ms)} ago`;
}

/** Parses an ISO date-time (with or without an offset; without one it is the viewer's local time). */
export function parseTime(iso: string): number {
  return new Date(iso).getTime();
}

/** "Fri, Dec 18 · 09:00" in the viewer's locale-neutral English. */
export function dateTimeText(at: number): string {
  const d = new Date(at);
  const day = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return `${day} · ${time}`;
}

/** A local calendar day as `yyyy-mm-dd`. */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "Wed, Dec 9" for a `yyyy-mm-dd` day. */
export function dayText(key: string): string {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export type CalendarCell = { key: string; day: number; inMonth: boolean };

/** A month (`yyyy-mm`) as whole weeks from Monday, with the neighbouring months' days filling the edges. */
export function monthGrid(month: string): CalendarCell[] {
  const [y, m] = month.split("-").map(Number);
  const first = new Date(y!, m! - 1, 1);
  const lead = (first.getDay() + 6) % 7;
  const days = new Date(y!, m!, 0).getDate();
  const count = Math.ceil((lead + days) / 7) * 7;
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(y!, m! - 1, 1 - lead + i);
    return { key: dayKey(d), day: d.getDate(), inMonth: i >= lead && i < lead + days };
  });
}

const RANK: Record<Tone, number> = { neutral: 0, good: 1, info: 2, warn: 3, bad: 4 };

/** The loudest of a day's tones, for its one dot. */
export function loudest(tones: (Tone | undefined)[]): Tone {
  return tones.reduce<Tone>((a, t) => (RANK[t ?? "neutral"] > RANK[a] ? t! : a), "neutral");
}

/** Events from `today` on, soonest first (by date, then time text), at most `limit`. */
export function upcoming<E extends { date: string; time?: string }>(events: E[], today: string, limit: number): E[] {
  return events
    .filter(e => e.date >= today)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""))
    .slice(0, limit);
}
