import { describe, expect, it } from "vitest";
import { widgetDocSchema } from "../widget";
import { dayNumber, dayString, fraction, gaugeTone, heatGrid, niceScale, niceStep, shares, weekday } from "./numbers.math";
import { SAMPLES } from "./numbers.samples";

const ok = (doc: unknown) => widgetDocSchema.safeParse(doc).success;

describe("numbers samples", () => {
  it("has one valid sample per kind", () => {
    expect(SAMPLES.map(s => s.kind)).toEqual(["trend", "gauge", "chart", "segmented", "heatmap"]);
    for (const s of SAMPLES) {
      expect(s.doc.kind).toBe(s.kind);
      expect(widgetDocSchema.safeParse(s.doc).error?.issues ?? []).toEqual([]);
    }
  });
});

describe("numbers schemas", () => {
  it("rejects incomplete or wrong documents", () => {
    expect(ok({ kind: "chart", title: "X", data: {} })).toBe(false);
    expect(ok({ kind: "chart", title: "X", data: { series: [] } })).toBe(false);
    expect(ok({ kind: "chart", title: "X", data: { type: "pie", series: [{ name: "a", values: [1] }] } })).toBe(false);
    expect(ok({ kind: "chart", title: "X", data: { series: [{ name: "a", values: [1] }], extra: 1 } })).toBe(false);
    expect(ok({ kind: "trend", title: "X", data: { value: "1", series: [1] } })).toBe(false);
    expect(ok({ kind: "trend", title: "X", data: { value: "1", series: [1, "2"] } })).toBe(false);
    expect(ok({ kind: "gauge", title: "X", data: { value: 5, min: 10, max: 10 } })).toBe(false);
    expect(ok({ kind: "gauge", title: "X", data: { value: "5" } })).toBe(false);
    expect(ok({ kind: "segmented", title: "X", data: { items: [] } })).toBe(false);
    expect(ok({ kind: "segmented", title: "X", data: { items: [{ label: "a", value: -1 }] } })).toBe(false);
    expect(ok({ kind: "heatmap", title: "X", data: { days: { "Dec 5": 1 } } })).toBe(false);
    expect(ok({ kind: "heatmap", title: "X", data: { days: {}, weeks: 27 } })).toBe(false);
    const tooMany = Object.fromEntries(Array.from({ length: 401 }, (_, i) => [dayString(20000 + i), 1]));
    expect(ok({ kind: "heatmap", title: "X", data: { days: tooMany } })).toBe(false);
  });

  it("accepts the minimal documents", () => {
    expect(ok({ kind: "chart", title: "X", data: { series: [{ name: "a", values: [1] }] } })).toBe(true);
    expect(ok({ kind: "trend", title: "X", data: { value: "1", series: [1, 2] } })).toBe(true);
    expect(ok({ kind: "gauge", title: "X", data: { value: 5 } })).toBe(true);
    expect(ok({ kind: "segmented", title: "X", data: { items: [{ label: "a", value: 0 }] } })).toBe(true);
    expect(ok({ kind: "heatmap", title: "X", data: { days: [{ date: "2026-12-05", count: 2 }] } })).toBe(true);
    expect(ok({ kind: "heatmap", title: "X", data: { days: {} } })).toBe(true);
  });
});

describe("scales", () => {
  it("rounds steps up to numbers that read well", () => {
    expect(niceStep(3.67)).toBe(4);
    expect(niceStep(0.3)).toBeCloseTo(0.3);
    expect(niceStep(70)).toBe(80);
    expect(niceStep(1100)).toBe(2000);
    expect(niceStep(0)).toBe(1);
  });

  it("includes zero and splits into three steps", () => {
    expect(niceScale(0, 11)).toEqual({ lo: 0, hi: 12, step: 4 });
    expect(niceScale(2, 2)).toEqual({ lo: 0, hi: 2.4, step: 0.8 });
    expect(niceScale(-5, 10)).toEqual({ lo: -5, hi: 10, step: 5 });
    expect(niceScale(-6, 10)).toEqual({ lo: -6, hi: 12, step: 6 });
    expect(niceScale(0, 0)).toEqual({ lo: 0, hi: 3, step: 1 });
  });

  it("clamps a gauge's fraction", () => {
    expect(fraction(50, 0, 200)).toBe(0.25);
    expect(fraction(-1, 0, 10)).toBe(0);
    expect(fraction(11, 0, 10)).toBe(1);
  });
});

describe("gauge tone", () => {
  it("treats high as worse by default, like load or latency", () => {
    expect(gaugeTone({ value: 50, warn: 70, bad: 90 })).toBe("good");
    expect(gaugeTone({ value: 75, warn: 70, bad: 90 })).toBe("warn");
    expect(gaugeTone({ value: 95, warn: 70, bad: 90 })).toBe("bad");
  });

  it("reads high as healthy when warn is above bad or `better` says so", () => {
    expect(gaugeTone({ value: 73, warn: 25, bad: 10 })).toBe("good");
    expect(gaugeTone({ value: 20, warn: 25, bad: 10 })).toBe("warn");
    expect(gaugeTone({ value: 20, warn: 25, better: "high" })).toBe("warn");
    expect(gaugeTone({ value: 30, warn: 25 })).toBe("warn");
  });

  it("keeps an explicit tone and falls back to info without thresholds", () => {
    expect(gaugeTone({ value: 99, warn: 50, tone: "neutral" })).toBe("neutral");
    expect(gaugeTone({ value: 99 })).toBe("info");
  });
});

describe("shares", () => {
  it("gives percents of the sum, or of a larger total", () => {
    expect(shares([1412, 12, 6, 38])).toEqual(["96.2%", "0.8%", "0.4%", "2.6%"]);
    expect(shares([1, 1], 4)).toEqual(["25.0%", "25.0%"]);
    expect(shares([1, 0])).toEqual(["100%", "0%"]);
    expect(shares([1, 9999])).toEqual(["<0.1%", "100%"]);
    expect(shares([0, 0])).toEqual(["0%", "0%"]);
  });
});

describe("heatmap days", () => {
  const sat = dayNumber("2026-12-05");

  it("does day math in whole days", () => {
    expect(dayString(sat)).toBe("2026-12-05");
    expect(weekday(sat)).toBe(5);
    expect(weekday(dayNumber("2026-11-30"))).toBe(0);
    expect(dayNumber("2026-03-01") - dayNumber("2026-02-28")).toBe(1);
  });

  it("lays weeks Monday to Sunday ending with the end day, later days hidden", () => {
    const g = heatGrid({ days: { "2026-12-05": 4, "2026-12-04": 2, "2026-12-03": 1, "2026-12-01": 3 }, weeks: 2 }, sat);
    expect(g.columns).toHaveLength(2);
    expect(g.columns[0]![0]!.date).toBe("2026-11-23");
    expect(g.columns[1]![5]).toMatchObject({ date: "2026-12-05", count: 4, level: 4, today: true, future: false });
    expect(g.columns[1]![6]).toMatchObject({ date: "2026-12-06", future: true });
    expect(g.columns[1]![3]!.level).toBe(1);
    expect(g.columns[1]![2]!.level).toBe(0);
    expect(g.total).toBe(10);
    expect(g.max).toBe(4);
    expect(g.streak).toBe(3);
  });

  it("counts the streak from yesterday while today is still empty, and sums repeated dates", () => {
    const g = heatGrid({ days: [{ date: "2026-12-04", count: 1 }, { date: "2026-12-03", count: 1 }, { date: "2026-12-03", count: 2 }] }, sat);
    expect(g.streak).toBe(2);
    expect(g.total).toBe(4);
    expect(g.columns).toHaveLength(12);
  });

  it("sizes weeks from the data, between 12 and 26, and leaves days outside the window out of the total", () => {
    expect(heatGrid({ days: { "2026-01-05": 1 } }, sat).columns).toHaveLength(26);
    const g = heatGrid({ days: { "2026-01-05": 5, "2026-12-05": 1 }, weeks: 4 }, sat);
    expect(g.total).toBe(1);
    expect(heatGrid({ days: {}, end: "2026-12-06", weeks: 1 }, sat).columns[0]!.every(c => !c.future)).toBe(true);
  });
});
