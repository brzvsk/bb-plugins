import { describe, expect, it } from "vitest";
import { projectTag } from "./contract";
import { Producers, runShell, type CommandResult } from "./producers";
import { entriesFor, listEntries, readEntry, removeEntry, writeDoc, writeProducer, type Kv } from "./store";
import { isStale, parseProducerOutput, type Producer, type WidgetDoc } from "./widget";

function memoryKv(): Kv {
  const rows = new Map<string, unknown>();
  return {
    get: async <T,>(key: string) => structuredClone(rows.get(key)) as T | undefined,
    set: async (key, value) => void rows.set(key, structuredClone(value)),
    delete: async key => void rows.delete(key),
    list: async (prefix = "") => [...rows.keys()].filter(k => k.startsWith(prefix)),
  };
}

const status = (label: string): WidgetDoc => ({ kind: "status", title: "Connections", data: { items: [{ label, tone: "good" }] } });
const producer: Producer = { command: "check", every: 10, when: "watched", timeout: 5 };

describe("parseProducerOutput", () => {
  it("takes the whole stdout or its last line as the document", () => {
    expect(parseProducerOutput(JSON.stringify(status("a")))).toMatchObject({ ok: true, doc: { kind: "status" } });
    expect(parseProducerOutput(`checking…\n${JSON.stringify({ kind: "markdown", title: "State", data: { text: "ok" } })}\n`)).toMatchObject({ ok: true, doc: { kind: "markdown" } });
  });

  it("accepts separators among items, with or without a label", () => {
    const doc = { kind: "list", title: "Calls", data: { items: [{ separator: true, label: "Today" }, { title: "Sync" }, { separator: true }, { title: "Retro" }] } };
    expect(parseProducerOutput(JSON.stringify(doc)).ok).toBe(true);
    expect(parseProducerOutput(JSON.stringify({ ...doc, data: { items: [{ separator: false }] } })).ok).toBe(false);
  });

  it("names what is wrong", () => {
    expect(parseProducerOutput("")).toEqual({ ok: false, error: "the command printed nothing" });
    expect(parseProducerOutput("nope")).toEqual({ ok: false, error: "stdout is not JSON" });
    const bad = parseProducerOutput(JSON.stringify({ kind: "status", title: "X", data: { items: [{ tone: "good" }] } }));
    expect(bad.ok).toBe(false);
    expect(!bad.ok && bad.error).toContain("data.items.0.label");
    expect(parseProducerOutput(JSON.stringify({ kind: "chart", title: "X", data: {} })).ok).toBe(false);
  });
});

describe("store", () => {
  it("keeps the producer through pushes and scopes widgets per project plus every project", async () => {
    const kv = memoryKv();
    await writeProducer(kv, "p1", "conn", producer);
    await writeDoc(kv, "p1", "conn", status("msk"), 100);
    await writeDoc(kv, "p2", "other", status("ams"), 100);
    await writeDoc(kv, "*", "calls", { kind: "list", title: "Calls", data: { items: [] } }, 100);
    const entry = await readEntry(kv, "p1", "conn");
    expect(entry?.producer).toEqual(producer);
    expect(entry?.updatedAt).toBe(100);
    expect((await entriesFor(kv, "p1")).map(e => e.id).sort()).toEqual(["calls", "conn"]);
    expect((await listEntries(kv)).length).toBe(3);
    expect(await removeEntry(kv, "p1", "conn")).toBe(true);
    expect(await removeEntry(kv, "p1", "conn")).toBe(false);
  });

  it("does not mix a project whose id starts like another's", async () => {
    const kv = memoryKv();
    await writeDoc(kv, "proj_a", "x", status("a"), 1);
    await writeDoc(kv, "proj_ab", "y", status("b"), 1);
    expect((await entriesFor(kv, "proj_a")).map(e => e.id)).toEqual(["x"]);
  });
});

describe("Producers", () => {
  function setup(results: CommandResult[]) {
    const kv = memoryKv();
    let now = 1_000;
    const tags: string[][] = [];
    const calls: string[] = [];
    const producers = new Producers(
      kv,
      t => tags.push(t),
      async command => (calls.push(command), results.shift() ?? { ok: false, error: "no more" }),
      () => now,
    );
    return { kv, producers, tags, calls, advance: (ms: number) => void (now += ms) };
  }

  it("runs watched producers only for the project in view and only when due", async () => {
    const { kv, producers, calls, tags, advance } = setup([
      { ok: true, stdout: JSON.stringify(status("first")) },
      { ok: true, stdout: JSON.stringify(status("second")) },
    ]);
    await writeProducer(kv, "p1", "conn", producer);
    await writeProducer(kv, "p2", "conn", { ...producer, command: "elsewhere" });
    await writeProducer(kv, "p1", "timer", { ...producer, when: "always", command: "timer" });

    await producers.tickWatched("p1");
    expect(calls).toEqual(["check"]);
    expect(tags.every(t => t[0] === projectTag("p1"))).toBe(true);
    advance(5_000);
    await producers.tickWatched("p1");
    expect(calls).toEqual(["check"]);
    advance(5_000);
    await producers.tickWatched("p1");
    expect(calls).toEqual(["check", "check"]);
    const entry = await readEntry(kv, "p1", "conn");
    expect(entry?.doc?.kind === "status" && entry.doc.data.items[0]?.label).toBe("second");

    await producers.tickAlways();
    expect(calls.at(-1)).toBe("timer");
  });

  it("after a reload takes the stored data time as the last run, so a fresh widget is not rerun", async () => {
    const { kv, producers, calls, advance } = setup([{ ok: true, stdout: JSON.stringify(status("x")) }]);
    await writeProducer(kv, "p1", "conn", { ...producer, every: 3600 });
    await writeDoc(kv, "p1", "conn", status("old"), 1_000);
    advance(600_000);
    await producers.tickWatched("p1");
    expect(calls).toEqual([]);
    advance(3_000_000);
    await producers.tickWatched("p1");
    expect(calls).toEqual(["check"]);
  });

  it("keeps the last document when a run fails and clears the error on the next success", async () => {
    const { kv, producers } = setup([
      { ok: true, stdout: JSON.stringify(status("good")) },
      { ok: false, error: "exit 1: unreachable" },
      { ok: true, stdout: "not json" },
      { ok: true, stdout: JSON.stringify(status("back")) },
    ]);
    const entry = (await writeProducer(kv, "p1", "conn", producer)) as Parameters<Producers["run"]>[0];
    expect(await producers.run(entry)).toBeNull();
    expect(await producers.run(entry)).toBe("exit 1: unreachable");
    let stored = await readEntry(kv, "p1", "conn");
    expect(stored?.doc?.kind === "status" && stored.doc.data.items[0]?.label).toBe("good");
    expect(stored?.error).toBe("exit 1: unreachable");
    expect(await producers.run(entry)).toBe("stdout is not JSON");
    expect(await producers.run(entry)).toBeNull();
    stored = await readEntry(kv, "p1", "conn");
    expect(stored?.error).toBeNull();
    expect(stored?.doc?.kind === "status" && stored.doc.data.items[0]?.label).toBe("back");
  });

  it("does not start a second run of a widget while one is going", async () => {
    const kv = memoryKv();
    let release!: (r: CommandResult) => void;
    let calls = 0;
    const producers = new Producers(kv, () => {}, () => (calls++, new Promise(r => (release = r))));
    const entry = (await writeProducer(kv, "p1", "conn", producer)) as Parameters<Producers["run"]>[0];
    const first = producers.run(entry);
    expect(producers.isRunning(entry)).toBe(true);
    expect(await producers.run(entry)).toBeNull();
    expect(calls).toBe(1);
    release({ ok: true, stdout: JSON.stringify(status("x")) });
    await first;
    expect(producers.isRunning(entry)).toBe(false);
  });
});

describe("runShell", () => {
  it("returns stdout, reports a failing exit with stderr, and kills a run past its timeout", async () => {
    expect(await runShell("printf '%s' hello", 5)).toEqual({ ok: true, stdout: "hello" });
    expect(await runShell("echo boom >&2; exit 3", 5)).toEqual({ ok: false, error: "exit 3: boom" });
    expect(await runShell("sleep 5", 1)).toEqual({ ok: false, error: "timed out after 1s" });
  });
});

describe("views", () => {
  it("marks data older than staleAfter", () => {
    const doc = { ...status("x"), staleAfter: 60 };
    expect(isStale({ doc, updatedAt: 0 }, 59_000)).toBe(false);
    expect(isStale({ doc, updatedAt: 0 }, 61_000)).toBe(true);
    expect(isStale({ doc: status("x"), updatedAt: 0 }, 10 ** 9)).toBe(false);
  });
});

describe("groups", () => {
  it("lets a status row fold its own rows, one level deep", async () => {
    const { widgetDocSchema } = await import("./widget");
    const group = { label: "Остальные 7 в порядке", tone: "good", items: [{ label: "cockpit", value: "29.11 13:07", tone: "good" }] };
    expect(widgetDocSchema.safeParse({ kind: "status", title: "Бэкапы", data: { items: [group] } }).success).toBe(true);
    const nested = { ...group, items: [{ ...group, label: "inner" }] };
    expect(widgetDocSchema.safeParse({ kind: "status", title: "Бэкапы", data: { items: [nested] } }).success).toBe(false);
  });
});

describe("actions", () => {
  it("accepts an action on rows and up to three header actions, and nothing that sends by itself", async () => {
    const { widgetDocSchema } = await import("./widget");
    const doc = {
      kind: "status",
      title: "Бэкапы",
      actions: [{ label: "Разобрать всё", prompt: "Разберись со всеми красными" }],
      data: { items: [{ label: "nona-lab", value: "сбой", tone: "bad", action: { prompt: "Почини", context: "cockpit --json jobs runs" } }] },
    };
    expect(widgetDocSchema.safeParse(doc).success).toBe(true);
    expect(widgetDocSchema.safeParse({ ...doc, data: { items: [{ label: "x", action: { prompt: "p", send: true } }] } }).success).toBe(false);
    expect(widgetDocSchema.safeParse({ ...doc, actions: Array(4).fill(doc.actions[0]) }).success).toBe(false);
  });

  it("puts the prompt first, then where it came from, the row, the source error and the extra context", async () => {
    const { composePrompt, rowText } = await import("./widget");
    const row = rowText({ label: "nona-lab", value: "сбой · 30.11", detail: "exit 75", tone: "bad" });
    expect(row).toEqual(["nona-lab: сбой · 30.11", "exit 75"]);
    const text = composePrompt({ prompt: " Почини бэкап ", context: "cockpit --json jobs runs" }, { project: "☸️ COCKPIT", widget: "Бэкапы", updatedAt: null, row, error: "timed out" });
    expect(text.split("\n")).toEqual(["Почини бэкап", "", "— из виджета «Бэкапы» (☸️ COCKPIT) —", "nona-lab: сбой · 30.11", "exit 75", "ошибка источника: timed out", "cockpit --json jobs runs"]);
    expect(rowText({ title: "Звонок", time: "04.12", detail: "без проекта" })).toEqual(["Звонок: 04.12", "без проекта"]);
  });
});

describe("order and custom renderers", () => {
  it("puts the saved order first and the rest after it as they were added, oldest first", async () => {
    const { applyOrder } = await import("./widget");
    const v = (project: string, id: string, createdAt?: number) => ({ project, id, createdAt });
    const views = [v("p", "a", 30), v("p", "b", 10), v("*", "c", 20), v("p", "d")];
    expect(applyOrder(views, ["p/a", "*/c"]).map(x => x.id)).toEqual(["a", "c", "d", "b"]);
    expect(applyOrder(views, ["gone/x"]).map(x => x.id)).toEqual(["d", "b", "c", "a"]);
  });

  it("moves the order documents used to carry into the project's saved order and strips it", async () => {
    const { migrateDocOrder, readOrder, listEntries } = await import("./store");
    const kv = memoryKv();
    const old = (id: string, order: number) => ({ id, project: "p", doc: { ...status(id), title: id, order }, updatedAt: 1, error: null, errorAt: null, producer: null });
    await kv.set("w:p:calls", old("calls", 4));
    await kv.set("w:p:backups", old("backups", 1));
    await kv.set("w:p:jobs", old("jobs", 3));
    expect(await migrateDocOrder(kv)).toBe(3);
    expect(await readOrder(kv, "p")).toEqual(["p/backups", "p/jobs", "p/calls"]);
    expect((await listEntries(kv, "p")).length).toBe(3);
    expect(await migrateDocOrder(kv)).toBe(0);
  });

  it("accepts a custom widget with any JSON value and a renderer name", async () => {
    const { widgetDocSchema } = await import("./widget");
    expect(widgetDocSchema.safeParse({ kind: "custom", title: "Map", data: { renderer: "hosts-map", value: { hosts: [{ x: 1 }] } } }).success).toBe(true);
    expect(widgetDocSchema.safeParse({ kind: "custom", title: "Map", data: { renderer: "Bad Name", value: 1 } }).success).toBe(false);
  });

  it("takes only height and act messages from a renderer, bounded", async () => {
    const { readRendererMessage, buildSrcdoc } = await import("./custom");
    expect(readRendererMessage({ source: "pw-renderer", type: "height", height: 5000 })).toEqual({ type: "height", height: 600 });
    expect(readRendererMessage({ source: "pw-renderer", type: "act", prompt: "Почини", context: "x" })).toEqual({ type: "act", action: { prompt: "Почини", context: "x" } });
    expect(readRendererMessage({ source: "pw-renderer", type: "act", prompt: "x".repeat(2001) })).toBeNull();
    expect(readRendererMessage({ source: "pw-renderer", type: "send", prompt: "x" })).toBeNull();
    expect(readRendererMessage({ source: "other", type: "height", height: 10 })).toBeNull();
    const doc = buildSrcdoc("<div id=r></div>", ":root{}");
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain("window.widget");
    expect(doc.indexOf("<div id=r>")).toBeGreaterThan(doc.indexOf("</head>"));
  });
});
