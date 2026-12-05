import { describe, expect, it } from "vitest";
import { widgetDocSchema } from "../widget";
import { barWidths, boardNote, jobDuration, runStatus, severityCounts } from "./incidents.schema";
import { SAMPLES } from "./incidents.samples";

const doc = (kind: string, data: unknown) => ({ kind, title: "X", data });
const valid = (kind: string, data: unknown) => widgetDocSchema.safeParse(doc(kind, data)).success;

describe("incidents samples", () => {
  it("each validates", () => {
    expect(SAMPLES.map(s => s.kind)).toEqual(["health", "pipeline", "findings", "board", "logs"]);
    for (const sample of SAMPLES) {
      const parsed = widgetDocSchema.safeParse(sample.doc);
      expect(parsed.success, `${sample.kind}: ${parsed.error?.message}`).toBe(true);
      expect(sample.what).not.toBe("TODO");
    }
  });

  it("each with rows has a row action", () => {
    for (const sample of SAMPLES.filter(s => s.kind !== "logs")) expect(JSON.stringify(sample.doc.data)).toContain('"action"');
  });
});

describe("incidents schemas reject bad documents", () => {
  it("health", () => {
    expect(valid("health", { items: [{ label: "A", state: "on-track" }, { separator: true }] })).toBe(true);
    expect(valid("health", {})).toBe(false);
    expect(valid("health", { items: [{ label: "A", state: "fine" }] })).toBe(false);
    expect(valid("health", { items: [{ label: "", state: "done" }] })).toBe(false);
    expect(valid("health", { items: [{ label: "A", state: "done", tone: "good" }] })).toBe(false);
  });

  it("pipeline", () => {
    expect(valid("pipeline", { jobs: [] })).toBe(true);
    expect(valid("pipeline", {})).toBe(false);
    expect(valid("pipeline", { jobs: [{ label: "lint", status: "ok" }] })).toBe(false);
    expect(valid("pipeline", { jobs: [{ label: "lint", status: "passed", duration: -1 }] })).toBe(false);
    expect(valid("pipeline", { jobs: [{ label: "lint", status: "passed", duration: "18s" }] })).toBe(false);
  });

  it("findings", () => {
    expect(valid("findings", { items: [{ severity: "low", title: "t", count: 2 }] })).toBe(true);
    expect(valid("findings", { items: [{ severity: "severe", title: "t" }] })).toBe(false);
    expect(valid("findings", { items: [{ severity: "low", title: "t", count: 1.5 }] })).toBe(false);
    expect(valid("findings", { items: [], totals: { blocker: 1 } })).toBe(false);
  });

  it("board", () => {
    expect(valid("board", { columns: [{ label: "Todo", count: 3 }] })).toBe(true);
    expect(valid("board", { columns: [] })).toBe(false);
    expect(valid("board", { columns: Array.from({ length: 7 }, (_, i) => ({ label: `c${i}`, count: 1 })) })).toBe(false);
    expect(valid("board", { columns: [{ label: "Todo", count: -1 }] })).toBe(false);
  });

  it("logs", () => {
    expect(valid("logs", { lines: [{ text: "plain" }] })).toBe(true);
    expect(valid("logs", { lines: [{ text: "x", level: "fatal" }] })).toBe(false);
    expect(valid("logs", { lines: Array.from({ length: 201 }, () => ({ text: "x" })) })).toBe(false);
    expect(valid("logs", { lines: [{ text: "x".repeat(2001) }] })).toBe(false);
  });
});

describe("incidents helpers", () => {
  it("derives the run status from its jobs unless given", () => {
    const run = (...statuses: string[]) => runStatus({ jobs: statuses.map(status => ({ label: "j", status })) } as never);
    expect(run("passed", "failed", "running")).toBe("failed");
    expect(run("passed", "running")).toBe("running");
    expect(run("passed", "queued")).toBe("running");
    expect(run("queued", "queued")).toBe("queued");
    expect(run("passed", "skipped")).toBe("passed");
    expect(run("skipped")).toBe("skipped");
    expect(runStatus({ status: "passed", jobs: [{ label: "j", status: "failed" }] })).toBe("passed");
  });

  it("formats job durations", () => {
    expect(jobDuration(18)).toBe("18s");
    expect(jobDuration(161)).toBe("2m 41s");
    expect(jobDuration(243.4)).toBe("4m 03s");
    expect(jobDuration(3720)).toBe("1h 02m");
  });

  it("scales duration bars to the longest job", () => {
    expect(barWidths([{ duration: 50 }, { duration: 100 }, {}, { duration: 0.1 }])).toEqual([50, 100, 0, 2]);
    expect(barWidths([{}, {}])).toEqual([0, 0]);
  });

  it("counts findings by severity, preferring totals", () => {
    const items = [{ severity: "high", title: "a" }, { separator: true }, { severity: "high", title: "b" }, { severity: "low", title: "c" }] as never;
    expect(severityCounts({ items })).toEqual([
      { severity: "high", count: 2 },
      { severity: "low", count: 1 },
    ]);
    expect(severityCounts({ items, totals: { critical: 1, low: 0 } })).toEqual([
      { severity: "critical", count: 1 },
      { severity: "high", count: 2 },
    ]);
  });

  it("names the columns over their WIP limit unless a note is given", () => {
    const columns = [{ label: "Doing", count: 5, limit: 4 }, { label: "Review", count: 4, limit: 4 }];
    expect(boardNote({ columns })).toBe("Doing is over its limit of 4");
    expect(boardNote({ columns: [...columns, { label: "QA", count: 3, limit: 1 }] })).toBe("Doing, QA are over their limits");
    expect(boardNote({ columns: [{ label: "Todo", count: 9 }] })).toBeNull();
    expect(boardNote({ columns, note: "Freeze on Friday" })).toBe("Freeze on Friday");
  });
});
