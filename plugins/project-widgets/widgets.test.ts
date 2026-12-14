import { describe, expect, it } from "vitest";
import { projectTag } from "./contract";
import { Producers, runShell, type CommandResult } from "./producers";
import { entriesFor, listEntries, readEntry, readHeader, removeEntry, viewsOf, writeDoc, writeHeader, writeProducer, type Kv } from "./store";
import { isStale, parseProducerOutput, producerSchema, type Producer, type WidgetDoc } from "./widget";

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
const producer: Producer = { command: "check", every: 10, timeout: 5 };

const yes = async () => true;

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
  });

  it("reads producers stored with the old `when` field and runs them only while watched", () => {
    expect(producerSchema.parse({ ...producer, when: "always" })).toEqual(producer);
    expect(() => producerSchema.parse({ ...producer, typo: 1 })).toThrow();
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
  it("accepts steps that call bb's four surfaces, and nothing else", async () => {
    const { widgetDocSchema } = await import("./widget");
    const doc = (action: unknown) => ({ kind: "status", title: "Бэкапы", data: { items: [{ label: "nona-lab", tone: "bad", action }] } });
    const step = (call: string) => ({ steps: [{ call, args: { x: 1 } }] });
    for (const call of ["sdk.threads.spawn", "rpc.bb--github-pr-status.merge", "navigate.toThread", "composer.insert", "rpc.provider-codex.provider-usage.v1.getResource"]) {
      expect(widgetDocSchema.safeParse(doc(step(call))).success).toBe(true);
    }
    for (const call of ["window.alert", "sdk", "eval.x"]) expect(widgetDocSchema.safeParse(doc(step(call))).success).toBe(false);
    expect(widgetDocSchema.safeParse(doc({ prompt: "old shape" })).success).toBe(false);
    expect(widgetDocSchema.safeParse({ ...doc(step("sdk.threads.list")), actions: [{ steps: [{ call: "sdk.threads.list" }] }] }).success).toBe(false);
  });

  it("fills templates: whole-string ones keep their type, inline ones become text", async () => {
    const { fill } = await import("./actions");
    const scope = { row: { label: "nona-lab", value: "сбой" }, project: { id: "p1" }, prev: { id: "thr_1" } };
    expect(fill({ projectId: "{{project.id}}", prompt: "Почини {{row.label}}: {{row.value}}{{missing.x}}", obj: "{{row}}", list: ["{{prev.id}}"] }, scope)).toEqual({
      projectId: "p1",
      prompt: "Почини nona-lab: сбой",
      obj: { label: "nona-lab", value: "сбой" },
      list: ["thr_1"],
    });
  });

  it("runs steps in order on live objects, passes results along, and calls plugin RPC", async () => {
    const { runAction } = await import("./actions");
    const calls: unknown[] = [];
    const sdk = {
      threads: { spawn: async (a: unknown) => (calls.push(["spawn", a]), { id: "thr_9" }) },
      plugins: { callRpc: async (a: { pluginId: string; method: string; input: unknown }) => (calls.push(["rpc", a.pluginId, a.method, a.input]), { merged: true }) },
    };
    const navigate = { toThread: (id: string) => void calls.push(["toThread", id]) };
    class Composer {
      text = "";
      insert(part: string, options: unknown) {
        this.text += part;
        calls.push(["insert", part, options]);
      }
    }
    const composer = new Composer();
    await runAction(
      { steps: [{ call: "sdk.threads.spawn", args: { prompt: "{{source}}" } }, { call: "navigate.toThread", args: ["{{prev.id}}"] }] },
      { source: "из виджета" },
      { sdk, navigate, composer },
      yes,
    );
    const result = await runAction({ steps: [{ call: "rpc.bb--github-pr-status.merge", args: { method: "squash" } }] }, {}, { sdk, navigate, composer }, yes);
    await runAction({ steps: [{ call: "composer.insert", args: ["Почини", { at: "end", block: true }] }] }, {}, { sdk, navigate, composer }, yes);
    expect(calls).toEqual([
      ["spawn", { prompt: "из виджета" }],
      ["toThread", "thr_9"],
      ["rpc", "bb--github-pr-status", "merge", { method: "squash" }],
      ["insert", "Почини", { at: "end", block: true }],
    ]);
    expect(result).toEqual({ merged: true });
    expect(composer.text).toBe("Почини");
  });

  it("asks before an action with confirm and runs nothing when declined", async () => {
    const { runAction } = await import("./actions");
    const calls: string[] = [];
    const asked: string[] = [];
    const surfaces = { sdk: { threads: { archive: async () => void calls.push("archive") } }, navigate: {}, composer: {} };
    const action = { confirm: "Archive {{row.label}}?", steps: [{ call: "sdk.threads.archive" }] };
    const ask = (answer: boolean) => async (q: string) => (asked.push(q), answer);
    expect(await runAction(action, { row: { label: "old" } }, surfaces, ask(false))).toBeNull();
    expect(calls).toEqual([]);
    await runAction(action, { row: { label: "old" } }, surfaces, ask(true));
    expect(asked).toEqual(["Archive old?", "Archive old?"]);
    expect(calls).toEqual(["archive"]);
  });

  it("names the step that failed and why", async () => {
    const { runAction } = await import("./actions");
    const surfaces = { sdk: { threads: { send: async () => { throw new Error("thread is archived"); } } }, navigate: {}, composer: {} };
    await expect(runAction({ steps: [{ call: "sdk.threads.nope" }] }, {}, surfaces, yes)).rejects.toThrow("step 1: sdk.threads.nope: bb has no such method");
    await expect(runAction({ steps: [{ call: "sdk.threads.send", args: {} }] }, {}, surfaces, yes)).rejects.toThrow("step 1 (sdk.threads.send): thread is archived");
  });

  it("builds the source block for prompts and lists live methods for the catalog", async () => {
    const { sourceText, rowText } = await import("./widget");
    const { methodsOf } = await import("./actions");
    expect(sourceText({ project: "☸️ COCKPIT", widget: "Бэкапы", updatedAt: null, row: rowText({ label: "nona-lab", value: "сбой", detail: "exit 75" }), error: "timed out" }).split("\n")).toEqual([
      "— from the Бэкапы widget (☸️ COCKPIT) —",
      "nona-lab: сбой",
      "exit 75",
      "source error: timed out",
    ]);
    class Threads {
      list() {}
      events = { wait() {} };
    }
    expect(methodsOf({ threads: new Threads(), version: "1" }, "sdk", 3)).toEqual(["sdk.threads.events.wait", "sdk.threads.list"]);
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

  it("takes only height and do messages from a renderer, and checks the action", async () => {
    const { readRendererMessage, buildSrcdoc } = await import("./custom");
    expect(readRendererMessage({ source: "pw-renderer", type: "height", height: 5000 })).toEqual({ type: "height", height: 600, width: 0 });
    expect(readRendererMessage({ source: "pw-renderer", type: "height", height: 16, width: 41.2 })).toEqual({ type: "height", height: 16, width: 42 });
    const action = { steps: [{ call: "sdk.threads.list", args: { projectId: "p" } }] };
    expect(readRendererMessage({ source: "pw-renderer", type: "do", id: 3, action })).toEqual({ type: "do", id: 3, action });
    expect(readRendererMessage({ source: "pw-renderer", type: "do", id: 4, action: { steps: [{ call: "window.fetch" }] } })).toMatchObject({ type: "invalid", id: 4 });
    expect(readRendererMessage({ source: "pw-renderer", type: "send", prompt: "x" })).toBeNull();
    expect(readRendererMessage({ source: "other", type: "height", height: 10 })).toBeNull();
    const doc = buildSrcdoc("<div id=r></div>", ":root{}");
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain("call: function (call, args)");
    expect(doc.indexOf("<div id=r>")).toBeGreaterThan(doc.indexOf("</head>"));
  });
});

describe("stored entries across format changes", () => {
  it("keeps the widget and its producer when the stored document no longer fits", async () => {
    const { readEntry, listEntries } = await import("./store");
    const kv = memoryKv();
    await kv.set("w:p:jobs", { id: "jobs", project: "p", doc: { kind: "status", title: "Джобы", data: { items: [{ label: "x", action: { prompt: "old" } }] } }, updatedAt: 1, error: null, errorAt: null, producer });
    const entry = await readEntry(kv, "p", "jobs");
    expect(entry?.producer).toEqual(producer);
    expect(entry?.doc).toBeNull();
    expect(entry?.error).toContain("no longer fits");
    expect((await listEntries(kv, "p")).map(e => e.id)).toEqual(["jobs"]);
  });
});

describe("update hints", () => {
  it("says how often a widget updates itself and when it greys out, in plain units", async () => {
    const { humanDuration, updateHint } = await import("./widget");
    expect([20, 900, 3600, 5400, 432000, 86400].map(humanDuration)).toEqual(["20 s", "15 min", "1 h", "1 h 30 min", "5 days", "1 day"]);
    const doc = { ...status("x"), staleAfter: 3600 };
    expect(updateHint({ updatedAt: null, schedule: { every: 900 }, doc }).split("\n")).toEqual([
      "Refreshes itself every 15 min while this card is on screen.",
      "Greys out after 1 h without new data.",
    ]);
    expect(updateHint({ updatedAt: null, schedule: null, doc: status("x") })).toBe("Updates when its source sends new data.");
  });
});

describe("list favicons", () => {
  it("is a list-level flag, not a row field", async () => {
    const { widgetDocSchema } = await import("./widget");
    const row = { title: "GitHub PR", url: "https://github.com/acme/app/pulls" };
    expect(widgetDocSchema.safeParse({ kind: "list", title: "Закладки", data: { favicons: true, items: [row] } }).success).toBe(true);
    expect(widgetDocSchema.safeParse({ kind: "list", title: "Закладки", data: { items: [{ ...row, favicons: true }] } }).success).toBe(false);
  });
});

describe("header", () => {
  it("shows time and refresh unless the author hid them, and forgets the choice with the widget", async () => {
    const kv = memoryKv();
    await writeDoc(kv, "p1", "links", { kind: "list", title: "Links", data: { items: [] } }, 100);
    expect(await readHeader(kv, "p1/links")).toEqual({ time: true, refresh: true });
    await writeHeader(kv, "p1/links", { time: false, refresh: true });
    const [view] = await viewsOf(kv, await entriesFor(kv, "p1"), () => false);
    expect(view!.header).toEqual({ time: false, refresh: true });
    await removeEntry(kv, "p1", "links");
    expect(await readHeader(kv, "p1/links")).toEqual({ time: true, refresh: true });
  });
});

describe("badge", () => {
  it("takes a dot, a count or html, and nothing else", async () => {
    const { widgetDocSchema } = await import("./widget");
    const doc = (badge: unknown) => ({ kind: "status", title: "S", data: { items: [] }, badge });
    for (const badge of [{ dot: true }, { dot: "warn" }, { count: 3 }, { count: 0, tone: "bad" }, { html: "<b>1</b>" }])
      expect(widgetDocSchema.safeParse(doc(badge)).success).toBe(true);
    for (const badge of [{ dot: false }, { dot: "pink" }, { count: -1 }, { html: "" }, { dot: true, count: 1 }])
      expect(widgetDocSchema.safeParse(doc(badge)).success).toBe(false);
  });
});

it("runs only CLI-bound commands in the clicked widget and forgets them on removal", async () => {
  const { shellKey } = await import("./store");
  const { runNamed } = await import("./producers");
  const { runAction } = await import("./actions");
  const kv = memoryKv();
  await writeDoc(kv, "p", "w", {kind:"list", title:"Test", data:{items:[]}}, 1);
  await kv.set(shellKey("p","w"), {show:"printf ok"});
  await expect(runNamed(kv,"q","w","show")).rejects.toThrow();
  await expect(runNamed(kv,"p","w","toString")).rejects.toThrow();
  await expect(runNamed(kv,"p","w","show; echo")).rejects.toThrow();
  const shell = {run: (name: string) => runNamed(kv,"p","w",name)};
  expect(await runAction({steps:[{call:"shell.run",args:["show"]}]}, {}, {shell,sdk:{},navigate:{},composer:{}}, async()=>true)).toEqual({ok:true});
  await removeEntry(kv,"p","w");
  await expect(shell.run("show")).rejects.toThrow();
});
