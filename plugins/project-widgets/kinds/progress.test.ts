import { describe, expect, it } from "vitest";
import { widgetDocSchema } from "../widget";
import { SAMPLES } from "./progress.samples";
import { dayKey, loudest, monthGrid, progressText, progressTone, quotaText, quotaTone, relative, spanText, splitSpan, upcoming } from "./progress.math";

const valid = (doc: unknown) => widgetDocSchema.safeParse(doc).success;

describe("progress samples", () => {
  it.each(SAMPLES.map(s => [s.kind, s] as const))("%s validates and has a row action", (_, sample) => {
    expect(widgetDocSchema.parse(sample.doc)).toEqual(sample.doc);
    expect(sample.doc.kind).toBe(sample.kind);
    expect(JSON.stringify(sample.doc)).toContain("composer.insert");
  });
});

describe("progress schemas reject bad documents", () => {
  it.each([
    ["progress without done", { kind: "progress", title: "X", data: { items: [{ label: "a" }] } }],
    ["progress with a zero total", { kind: "progress", title: "X", data: { items: [{ label: "a", done: 1, total: 0 }] } }],
    ["progress with an unknown key", { kind: "progress", title: "X", data: { items: [{ label: "a", done: 1, percent: 3 }] } }],
    ["quota without a limit", { kind: "quota", title: "X", data: { items: [{ label: "a", used: 1 }] } }],
    ["quota with warnAt over 100", { kind: "quota", title: "X", data: { items: [{ label: "a", used: 1, limit: 2, warnAt: 120 }] } }],
    ["countdown with a non-ISO target", { kind: "countdown", title: "X", data: { target: "next friday" } }],
    ["countdown row without at", { kind: "countdown", title: "X", data: { target: "2026-12-18T09:00:00Z", items: [{ label: "a" }] } }],
    ["steps with no stages", { kind: "steps", title: "X", data: { items: [] } }],
    ["steps with an unknown status", { kind: "steps", title: "X", data: { items: [{ label: "a", status: "skipped" }] } }],
    ["steps with more than 8 stages", { kind: "steps", title: "X", data: { items: Array.from({ length: 9 }, (_, i) => ({ label: `s${i}` })) } }],
    ["calendar with a bad month", { kind: "calendar", title: "X", data: { month: "2026-13", events: [] } }],
    ["calendar with a bad date", { kind: "calendar", title: "X", data: { events: [{ date: "Dec 9", title: "a" }] } }],
    ["calendar without events", { kind: "calendar", title: "X", data: {} }],
  ])("%s", (_, doc) => expect(valid(doc)).toBe(false));

  it("accepts local and offset times, and separators in progress and quota", () => {
    expect(valid({ kind: "countdown", title: "X", data: { target: "2026-12-18T09:00:00" } })).toBe(true);
    expect(valid({ kind: "countdown", title: "X", data: { target: "2026-12-18T09:00:00+03:00", start: "2026-12-01T00:00:00Z" } })).toBe(true);
    expect(valid({ kind: "progress", title: "X", data: { items: [{ separator: true, label: "Jobs" }, { label: "a", done: 5 }] } })).toBe(true);
    expect(valid({ kind: "quota", title: "X", data: { items: [{ separator: true }, { label: "a", used: 5, limit: 10 }] } })).toBe(true);
  });
});

describe("progress math", () => {
  it("reads progress as percent or as done of total", () => {
    expect(progressText(62, undefined)).toBe("62%");
    expect(progressText(41, 60)).toBe("41 / 60");
    expect(progressText(140, undefined)).toBe("100%");
    expect(progressTone(41, 60)).toBe("info");
    expect(progressTone(60, 60)).toBe("good");
  });

  it("tones quotas by threshold and puts currency signs first", () => {
    expect(quotaTone(61, 200)).toBe("good");
    expect(quotaTone(82, 100)).toBe("warn");
    expect(quotaTone(92, 100)).toBe("bad");
    expect(quotaTone(92, 100, 95)).toBe("good");
    expect(quotaTone(96, 100, 95)).toBe("bad");
    expect(quotaText(462, 500, "$")).toBe("$462 of $500");
    expect(quotaText(61, 200, "GB")).toBe("61 of 200 GB");
    expect(quotaText(3, 4)).toBe("3 of 4");
  });

  it("splits and words time spans either side of now", () => {
    expect(splitSpan(-(2 * 86400 + 3 * 3600 + 4 * 60 + 5) * 1000)).toEqual({ days: 2, hours: 3, minutes: 4, seconds: 5 });
    expect(spanText(41 * 60_000)).toBe("41 min");
    expect(spanText(30_000)).toBe("under a minute");
    expect(spanText((3 * 3600 + 20 * 60) * 1000)).toBe("3 h 20 min");
    expect(spanText((26 * 3600) * 1000)).toBe("1 day 2 h");
    expect(relative(1_000 + 41 * 60_000, 1_000)).toBe("in 41 min");
    expect(relative(0, 3 * 86_400_000)).toBe("3 days ago");
  });

  it("lays a month out in whole Monday-first weeks", () => {
    const dec = monthGrid("2026-12");
    expect(dec.length % 7).toBe(0);
    expect(dec[0]).toEqual({ key: "2026-11-30", day: 30, inMonth: false });
    expect(dec[1]).toEqual({ key: "2026-12-01", day: 1, inMonth: true });
    expect(dec.filter(c => c.inMonth)).toHaveLength(31);
    const feb = monthGrid("2027-02");
    expect(feb.filter(c => c.inMonth)).toHaveLength(28);
    expect(feb[0]!.key).toBe("2027-02-01");
    expect(feb).toHaveLength(28);
  });

  it("lists upcoming events soonest first and marks a day by its loudest tone", () => {
    const events = [{ date: "2026-12-18", title: "b" }, { date: "2026-12-01", title: "past" }, { date: "2026-12-09", time: "11:00", title: "a2" }, { date: "2026-12-09", time: "09:00", title: "a1" }];
    expect(upcoming(events, "2026-12-05", 3).map(e => e.title)).toEqual(["a1", "a2", "b"]);
    expect(upcoming(events, "2026-12-05", 0)).toEqual([]);
    expect(loudest(["good", undefined, "warn", "info"])).toBe("warn");
    expect(loudest([undefined])).toBe("neutral");
    expect(dayKey(new Date(2026, 0, 3))).toBe("2026-01-03");
  });
});
