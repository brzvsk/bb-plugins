import { describe, expect, it } from "vitest";
import { widgetDocSchema } from "../widget";
import { SAMPLES } from "./content.samples";
import { checklistCount, tableRowScope } from "./content";

const valid = (doc: unknown) => widgetDocSchema.safeParse(doc).success;
const act = { steps: [{ call: "composer.focus" }] };

describe("content samples", () => {
  it.each(SAMPLES.map(s => [s.kind, s] as const))("%s validates and uses an action", (_, sample) => {
    expect(widgetDocSchema.parse(sample.doc)).toEqual(sample.doc);
    expect(sample.doc.kind).toBe(sample.kind);
    expect(sample.what).not.toBe("TODO");
    // An image has a link, not an action.
    if (sample.kind !== "image") expect(JSON.stringify(sample.doc)).toContain('"steps"');
  });
});

describe("content schemas reject bad documents", () => {
  it("timeline: an event needs a title, tones are known", () => {
    expect(valid({ kind: "timeline", title: "A", data: { items: [{ time: "10:00" }] } })).toBe(false);
    expect(valid({ kind: "timeline", title: "A", data: { items: [{ title: "x", tone: "red" }] } })).toBe(false);
    expect(valid({ kind: "timeline", title: "A", data: { items: [{ separator: true }, { title: "x", action: act }] } })).toBe(true);
  });

  it("table: needs columns, at most six; cells are strings or toned values", () => {
    expect(valid({ kind: "table", title: "T", data: { columns: [], rows: [] } })).toBe(false);
    expect(valid({ kind: "table", title: "T", data: { columns: Array(7).fill({ label: "c" }), rows: [] } })).toBe(false);
    expect(valid({ kind: "table", title: "T", data: { columns: [{ label: "a", align: "center" }], rows: [] } })).toBe(false);
    expect(valid({ kind: "table", title: "T", data: { columns: [{ label: "a" }], rows: [{ cells: [42] }] } })).toBe(false);
    expect(valid({ kind: "table", title: "T", data: { columns: [{ label: "a" }], rows: [{ cells: [{ value: "1", tone: "bad" }], action: act }] } })).toBe(true);
  });

  it("image: only https or data:image sources, http(s) links", () => {
    const image = (data: object) => valid({ kind: "image", title: "I", data: { src: "https://example.com/a.png", ...data } });
    expect(image({})).toBe(true);
    expect(image({ src: "data:image/png;base64,iVBORw0KGgo=" })).toBe(true);
    expect(image({ src: "http://example.com/a.png" })).toBe(false);
    expect(image({ src: "javascript:alert(1)" })).toBe(false);
    expect(image({ src: "data:text/html,<script>" })).toBe(false);
    expect(image({ url: "javascript:alert(1)" })).toBe(false);
    expect(valid({ kind: "image", title: "I", data: {} })).toBe(false);
  });

  it("checklist: items need a label; done is a boolean", () => {
    expect(valid({ kind: "checklist", title: "C", data: { items: [{ done: true }] } })).toBe(false);
    expect(valid({ kind: "checklist", title: "C", data: { items: [{ label: "x", done: "yes" }] } })).toBe(false);
  });

  it("launcher: every button needs an action, at most twelve, icon a plain name", () => {
    expect(valid({ kind: "launcher", title: "L", data: { items: [{ label: "Go" }] } })).toBe(false);
    expect(valid({ kind: "launcher", title: "L", data: { items: [] } })).toBe(false);
    expect(valid({ kind: "launcher", title: "L", data: { items: Array(13).fill({ label: "Go", action: act }) } })).toBe(false);
    expect(valid({ kind: "launcher", title: "L", data: { items: [{ label: "Go", icon: "<svg>", action: act }] } })).toBe(false);
    expect(valid({ kind: "launcher", title: "L", data: { items: [{ label: "Go", icon: "Rocket", action: act }] } })).toBe(true);
  });
});

describe("content helpers", () => {
  it("counts done checklist items without separators", () => {
    expect(checklistCount([{ label: "a", done: true }, { separator: true }, { label: "b" }, { label: "c", done: true }])).toEqual({ done: 2, total: 3 });
    expect(checklistCount([])).toEqual({ done: 0, total: 0 });
  });

  it("gives a table row's action the first cell as label and the rest as column-value pairs", () => {
    const columns = [{ label: "Route" }, { label: "p95" }, { label: "err" }];
    const scope = tableRowScope(columns, { cells: ["POST /checkout", { value: "1.24 s", tone: "bad" }], action: act });
    expect(scope).toEqual({ label: "POST /checkout", value: "p95 1.24 s", cells: ["POST /checkout", "1.24 s", ""], action: act });
  });
});
