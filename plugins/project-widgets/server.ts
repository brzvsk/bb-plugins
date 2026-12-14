import { PluginCliError, cliCommand, defineCli, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { OVERVIEW_TAG, projectTag, rendererTag, rpcContract } from "./contract";
import { methodsOf } from "./actions";
import { runNamed, Producers, sleep } from "./producers";
import { shellKey, entriesFor, listEntries, viewsOf, writeHeader, readHeader, listRenderers, migrateDocOrder, readEntry, readOrder, readRenderer, removeEntry, removeRenderer, toView, writeDoc, writeOrder, writeProducer, writeRenderer, type Kv } from "./store";
import { ALL_PROJECTS, RENDERER_ID, WIDGET_ID, applyOrder, describeIssues, producerSchema, widgetDocSchema, widgetKey, type Entry, type Producer, type WidgetDoc } from "./widget";


/** kv key of the app's last report of its action surfaces. */
const SURFACES = "surfaces";
/** How often a watched card looks for its producers that are due. */
const TICK_MS = 1000;

export default function plugin(bb: BbPluginApi) {
  const kv: Kv = bb.storage.kv;
  // What every card shows in a widget's header; read by the app with useSettings().
  bb.settings.define({
    placement: {
      type: "select",
      label: "Where widgets show",
      options: ["project", "thread", "both"],
      experimental_optionLabels: { project: "Project context (New thread screen)", thread: "Thread context (under the thread's context card)", both: "Both" },
      default: "project",
    },
  });
  // Every write also refreshes the settings page, which shows all widgets.
  const invalidate = (tags: string[]) => bb.rpc.experimental_invalidate([...tags, OVERVIEW_TAG]);
  const producers = new Producers(kv, invalidate);
  // Old documents carried their own `order`; move it into the saved order once, before anything reads.
  const ready = migrateDocOrder(kv).then(
    moved => void (moved && bb.log.info(`moved the order of ${moved} widget documents into saved project orders`)),
    error => bb.log.warn(`order migration: ${error}`),
  );

  async function push(project: string, id: string, doc: WidgetDoc): Promise<Entry> {
    const entry = await writeDoc(kv, project, id, doc, Date.now());
    invalidate([projectTag(project)]);
    return entry;
  }

  async function remove(project: string, id: string): Promise<boolean> {
    const removed = await removeEntry(kv, project, id);
    if (removed) invalidate([projectTag(project)]);
    return removed;
  }

  async function setProducer(project: string, id: string, producer: Producer): Promise<Entry> {
    const entry = await writeProducer(kv, project, id, producer);
    invalidate([projectTag(project)]);
    // Run it once now so the card has data without waiting a full interval.
    void producers.run({ ...entry, producer });
    return entry;
  }

  async function refresh(project: string, id: string): Promise<string | null> {
    const entry = await readEntry(kv, project, id);
    if (!entry) return `no widget ${project}/${id}`;
    if (!entry.producer) return `widget ${project}/${id} has no producer; it is updated by push`;
    const producer = entry.producer.refreshCommand
      ? { ...entry.producer, command: entry.producer.refreshCommand }
      : entry.producer;
    return producers.run({ ...entry, producer });
  }

  /** Accepts a project id, "*", "home"/"personal" for bb's personal project, or a unique part of a project's name. */
  async function resolveProject(value: string | undefined, fallback: string | undefined): Promise<string> {
    const wanted = (value ?? fallback ?? "").trim();
    if (!wanted) throw new PluginCliError("no project", { code: "project_required", hint: "Add --project <id|name|home|*>." });
    if (wanted === ALL_PROJECTS) return wanted;
    const projects = (await bb.sdk.projects.list({ includePersonal: true })) as { id: string; name: string; kind: string }[];
    if (wanted === "home" || wanted === "personal") {
      const personal = projects.find(p => p.kind === "personal");
      if (personal) return personal.id;
    }
    const exact = projects.find(p => p.id === wanted);
    if (exact) return exact.id;
    const matches = projects.filter(p => p.name.toLowerCase().includes(wanted.toLowerCase()));
    if (matches.length === 1) return matches[0]!.id;
    throw new PluginCliError(matches.length ? `"${wanted}" matches ${matches.length} projects` : `no project "${wanted}"`, {
      code: "project_not_found",
      hint: matches.length ? `Use an id: ${matches.map(p => `${p.id} (${p.name})`).join(", ")}` : "Run `bb project list` for ids.",
    });
  }

  function parseDoc(json: string): WidgetDoc {
    let raw: unknown;
    try {
      raw = JSON.parse(json);
    } catch {
      throw new PluginCliError("--json is not valid JSON", { code: "invalid_json" });
    }
    const parsed = widgetDocSchema.safeParse(raw);
    if (!parsed.success) throw new PluginCliError(describeIssues(parsed.error), { code: "invalid_widget", hint: "Kinds: status, list, kv, metrics, markdown. See the project-widgets skill." });
    return parsed.data;
  }

  function checkId(id: string): string {
    if (!WIDGET_ID.test(id)) throw new PluginCliError(`bad widget id "${id}"`, { code: "invalid_id", hint: "Use a lowercase slug: letters, digits, - and _, up to 48 characters." });
    return id;
  }

  const line = (e: Entry) =>
    `${e.project}/${e.id}\t${e.doc ? `${e.doc.kind} "${e.doc.title}"` : "(no data yet)"}\t${e.updatedAt ? `updated ${new Date(e.updatedAt).toISOString()}` : "never updated"}\t${e.producer ? `every ${e.producer.every}s while watched: ${e.producer.command}` : "push"}${e.producer?.refreshCommand ? `\trefresh: ${e.producer.refreshCommand}` : ""}${e.error ? `\terror: ${e.error}` : ""}`;

  async function projectNames(): Promise<Map<string, string>> {
    const projects = (await bb.sdk.projects.list({ includePersonal: true })) as { id: string; name: string; kind: string }[];
    return new Map(projects.map(p => [p.id, p.kind === "personal" ? "Home" : p.name]));
  }

  bb.rpc.register(rpcContract, {
    async shell({ project, id, name }) {
      return runNamed(kv, project, id, name);
    },
    async widgets({ projectId }) {
      await ready;
      const [entries, order] = await Promise.all([entriesFor(kv, projectId), readOrder(kv, projectId)]);
      return { widgets: applyOrder(await viewsOf(kv, entries, e => producers.isRunning(e)), order) };
    },
    async refresh({ project, id }) {
      return { error: await refresh(project, id) };
    },
    async overview() {
      await ready;
      const [all, names, renderers] = await Promise.all([listEntries(kv), projectNames(), listRenderers(kv)]);
      const scopes = [...new Set(all.map(e => e.project))].filter(p => p !== ALL_PROJECTS);
      // A project's list is its card: its own widgets and the ones for every project, in the card's order.
      const projects = await Promise.all(
        (scopes.length ? scopes : all.length ? [ALL_PROJECTS] : []).map(async projectId => {
          const entries = all.filter(e => e.project === projectId || e.project === ALL_PROJECTS);
          const order = await readOrder(kv, projectId);
          const views = await viewsOf(kv, entries, e => producers.isRunning(e));
          const widgets = applyOrder(
            views.map((v, i) => ({ ...v, key: widgetKey(v), producer: entries[i]!.producer })),
            order,
          );
          return { projectId, name: projectId === ALL_PROJECTS ? "Все проекты" : (names.get(projectId) ?? projectId), widgets };
        }),
      );
      projects.sort((a, b) => a.name.localeCompare(b.name));
      const usedBy = (name: string) => all.filter(e => e.doc?.kind === "custom" && e.doc.data.renderer === name).map(widgetKey);
      return { projects, renderers: renderers.map(r => ({ ...r, usedBy: usedBy(r.name) })) };
    },
    async setOrder({ projectId, keys }) {
      await writeOrder(kv, projectId, keys);
      invalidate([projectTag(projectId)]);
      return { ok: true };
    },
    async setHeader({ key, time, refresh }) {
      await writeHeader(kv, key, { time, refresh });
      invalidate([projectTag(key.slice(0, key.indexOf("/")))]);
      return { ok: true };
    },
    async renderer({ name }) {
      return { renderer: await readRenderer(kv, name) };
    },
    async reportSurfaces(surfaces) {
      await kv.set(SURFACES, { ...surfaces, at: Date.now() });
      return { ok: true };
    },
  });

  /**
   * Everything an action can call, read from live objects: the server's own sdk and the plugins'
   * published RPC now; navigate and composer as the app last reported them.
   */
  async function catalog(filter?: string): Promise<string> {
    const app = (await kv.get<{ sdk: string[]; navigate: string[]; composer: string[]; at: number }>(SURFACES)) ?? null;
    const sdk = [...new Set([...methodsOf(bb.sdk, "sdk", 3), ...(app?.sdk ?? [])])].sort();
    let rpc: string[] = [];
    try {
      const methods = (await bb.sdk.plugins.experimental_discoverRpc()) as { pluginId: string; method: string; description?: string }[];
      rpc = methods.map(m => `rpc.${m.pluginId}.${m.method}${m.description ? `  — ${m.description.split(". ")[0]}` : ""}`);
    } catch (error) {
      rpc = [`(rpc discovery failed: ${error})`];
    }
    const appNote = app ? `as the app reported them ${new Date(app.at).toISOString()}` : "not reported yet: open a project's New thread screen once";
    const sections: [string, string[]][] = [
      ["shell (registered for this widget via push --shells)", ["shell.run  — args: [name]"]],
      ["sdk (useSdk(); args: one object, see the SDK types or `bb <area> --help`)", sdk],
      ["rpc (any plugin's published RPC; args: its input; `bb plugin rpc inspect <plugin> <method>` for the schema)", rpc],
      [`navigate (useBbNavigate(); ${appNote})`, app?.navigate ?? []],
      [`composer (useComposer() of the New thread screen; ${appNote})`, app?.composer ?? []],
    ];
    const keep = (line: string) => !filter || line.toLowerCase().includes(filter.toLowerCase());
    return sections.map(([head, lines]) => `${head}\n${lines.filter(keep).map(l => `  ${l}`).join("\n") || "  (none)"}`).join("\n\n") + "\n";
  }

  async function setRenderer(name: string, html: string, description?: string, sample?: unknown): Promise<void> {
    await writeRenderer(kv, { name, html, ...(description ? { description } : {}), ...(sample !== undefined ? { sample } : {}), updatedAt: Date.now() });
    bb.rpc.experimental_invalidate([rendererTag(name), OVERVIEW_TAG]);
  }

  // Realtime while a card is on screen: producers run only as long as someone reads them. Work that
  // must happen unwatched is a bb automation that pushes its result.
  bb.rpc.experimental_whileWatched("widgets", async (read, signal) => {
    if (!("input" in read)) return;
    const { projectId } = read.input as { projectId: string };
    while (!signal.aborted) {
      await producers.tickWatched(projectId).catch(error => bb.log.warn(`watched producers of ${projectId}: ${error}`));
      await sleep(TICK_MS, signal);
    }
  });

  // Push from scripts and machines outside bb: POST {project, id, widget} with the plugin token.
  const pushBody = z.object({ project: z.string().min(1).max(200), id: z.string().regex(WIDGET_ID), widget: z.unknown() }).strict();
  bb.http.route(
    "POST",
    "/push",
    async c => {
      const body = pushBody.safeParse(await c.req.json().catch(() => null));
      if (!body.success) return c.json({ ok: false, error: describeIssues(body.error) }, 400);
      const doc = widgetDocSchema.safeParse(body.data.widget);
      if (!doc.success) return c.json({ ok: false, error: describeIssues(doc.error) }, 422);
      await push(body.data.project, body.data.id, doc.data);
      return c.json({ ok: true });
    },
    { auth: "token" },
  );

  const projectOption = { type: "string", description: 'Project id, "home", a unique part of its name, or "*" for every project. Defaults to the thread\'s project.' } as const;
  const idOption = { type: "string", required: true, description: "Widget id: lowercase letters, digits, - and _, up to 48 characters." } as const;

  bb.cli.register(
    defineCli({
      name: "widgets",
      summary: "Project widgets on the New thread screen: push data, attach scripts that produce it, list and remove",
      commands: {
        push: cliCommand({
          summary: "Write a widget document (replaces the widget's last data)",
          options: {
            project: projectOption,
            id: idOption,
            shells: { type: "string", description: "Replace this widget's named shell commands (JSON object). Use {} to clear." },
            json: { type: "string", required: true, stdin: true, description: 'Widget document: {"kind","title","data",...}. Use --json-stdin to pipe one line (up to 16 KiB).' },
          },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            const id = checkId(options.id);
            const doc = parseDoc(options.json);
            if (options.shells !== undefined) {
              const commands = z.record(z.string().regex(WIDGET_ID), z.string().min(1).max(4096)).parse(JSON.parse(options.shells));
              await kv.set(shellKey(project, id), commands);
            }
            await push(project, id, doc);
            return { exitCode: 0, stdout: `pushed ${project}/${options.id}\n` };
          },
        }),
        producer: cliCommand({
          summary: "Attach a command whose stdout is the widget document; the plugin runs it while the card is on screen",
          options: {
            project: projectOption,
            id: idOption,
            command: { type: "string", required: true, description: "Shell command run by /bin/sh on the bb server's machine; prints one widget document as JSON." },
            refreshCommand: { type: "string", description: "Optional command for the card's Refresh; defaults to --command." },
            every: { type: "integer", min: 2, max: 7 * 24 * 3600, default: 60, description: "Seconds between runs (2 or more)." },
            timeout: { type: "integer", min: 1, max: 600, default: 30, description: "Seconds before a run is killed." },
          },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            const producer = producerSchema.parse({ command: options.command, refreshCommand: options.refreshCommand, every: options.every, timeout: options.timeout });
            await setProducer(project, checkId(options.id), producer);
            return { exitCode: 0, stdout: `producer set for ${project}/${options.id}; first run started\n` };
          },
        }),
        run: cliCommand({
          summary: "Run a widget's producer now and wait for it",
          options: { project: projectOption, id: idOption },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            // A run already going is not started twice; say so instead of reporting a run that did not happen.
            if (producers.isRunning({ project, id: checkId(options.id) })) return { exitCode: 0, stdout: `${project}/${options.id} is already running; its result lands on the card\n` };
            const error = await refresh(project, checkId(options.id));
            if (error) throw new PluginCliError(error, { code: "run_failed" });
            return { exitCode: 0, stdout: `ran ${project}/${options.id}\n` };
          },
        }),
        "renderer set": cliCommand({
          summary: "Register or replace an HTML renderer for custom widgets",
          positionals: [{ name: "name", description: "Renderer name: lowercase letters, digits, - and _.", required: true }],
          options: {
            html: { type: "string", required: true, description: 'The renderer document (up to 200 KB). Pass a file with --html "$(cat renderer.html)".' },
            description: { type: "string", description: "One line on what it draws (settings page)." },
            sample: { type: "string", description: "JSON value to show the renderer with in the settings catalog: what a widget's data.value would be." },
          },
          async run({ positionals, options }) {
            if (!RENDERER_ID.test(positionals.name)) throw new PluginCliError(`bad renderer name "${positionals.name}"`, { code: "invalid_name" });
            if (options.html.length > 200_000) throw new PluginCliError("renderer over 200 KB", { code: "too_large" });
            let sample: unknown;
            if (options.sample !== undefined) {
              try {
                sample = JSON.parse(options.sample);
              } catch {
                throw new PluginCliError("--sample is not valid JSON", { code: "invalid_json" });
              }
            }
            await setRenderer(positionals.name, options.html, options.description, sample);
            return { exitCode: 0, stdout: `renderer ${positionals.name} set (${options.html.length} bytes)\n` };
          },
        }),
        "renderer list": cliCommand({
          summary: "List custom renderers and the widgets that use them",
          async run() {
            const [renderers, all] = await Promise.all([listRenderers(kv), listEntries(kv)]);
            if (!renderers.length) return { exitCode: 0, stdout: "no renderers\n" };
            const lines = renderers.map(r => {
              const users = all.filter(e => e.doc?.kind === "custom" && e.doc.data.renderer === r.name).map(widgetKey);
              return `${r.name}\t${r.html.length} bytes\tupdated ${new Date(r.updatedAt).toISOString()}\t${users.join(", ") || "unused"}${r.description ? `\t${r.description}` : ""}`;
            });
            return { exitCode: 0, stdout: lines.join("\n") + "\n" };
          },
        }),
        "renderer remove": cliCommand({
          summary: "Remove a custom renderer (widgets using it show that it is missing)",
          positionals: [{ name: "name", description: "Renderer name.", required: true }],
          async run({ positionals }) {
            if (!(await removeRenderer(kv, positionals.name))) throw new PluginCliError(`no renderer ${positionals.name}`, { code: "not_found" });
            bb.rpc.experimental_invalidate([rendererTag(positionals.name), OVERVIEW_TAG]);
            return { exitCode: 0, stdout: `removed renderer ${positionals.name}\n` };
          },
        }),
        order: cliCommand({
          summary: "Set the order of a project's card: the given widgets first, in this order; the rest keep theirs after them",
          options: {
            project: projectOption,
            ids: { type: "string", required: true, repeatable: true, split: ",", description: "Widget ids in the order wanted, comma-separated (a widget for every project as */id)." },
          },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            const present = new Map((await entriesFor(kv, project)).map(e => [e.id, widgetKey(e)]));
            const keys = options.ids.map(id => (id.includes("/") ? id : (present.get(id) ?? `${project}/${id}`)));
            const unknown = keys.filter(k => ![...present.values()].includes(k));
            if (unknown.length) throw new PluginCliError(`not on this card: ${unknown.join(", ")}`, { code: "not_found", hint: "Run `bb widgets list --project …` for ids." });
            const rest = (await readOrder(kv, project)).filter(k => !keys.includes(k));
            await writeOrder(kv, project, [...keys, ...rest]);
            invalidate([projectTag(project)]);
            return { exitCode: 0, stdout: `order of ${project}: ${keys.join(", ")}${rest.length ? `, then ${rest.join(", ")}` : ""}\n` };
          },
        }),
        header: cliCommand({
          summary: "Show or hide a widget's header time and Refresh button (the author's choice; both shown by default)",
          options: {
            project: projectOption,
            id: { type: "string", required: true, description: "Widget id (a widget for every project as */id)." },
            time: { type: "string", description: "on or off: the time it was updated." },
            refresh: { type: "string", description: "on or off: the Refresh button (only widgets with a script have one)." },
          },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            const present = new Map((await entriesFor(kv, project)).map(e => [e.id, widgetKey(e)]));
            const key = options.id.includes("/") ? options.id : present.get(options.id);
            if (!key || ![...present.values()].includes(key)) throw new PluginCliError(`not on this card: ${options.id}`, { code: "not_found", hint: "Run `bb widgets list --project …` for ids." });
            const flag = (name: string, value: string | undefined, current: boolean) => {
              if (value === undefined) return current;
              if (value === "on" || value === "off") return value === "on";
              throw new PluginCliError(`--${name} takes on or off`, { code: "invalid_input" });
            };
            const current = await readHeader(kv, key);
            const next = { time: flag("time", options.time, current.time), refresh: flag("refresh", options.refresh, current.refresh) };
            await writeHeader(kv, key, next);
            invalidate([projectTag(key.slice(0, key.indexOf("/")))]);
            return { exitCode: 0, stdout: `${key}: time ${next.time ? "on" : "off"}, refresh ${next.refresh ? "on" : "off"}\n` };
          },
        }),
        actions: cliCommand({
          summary: "List what a widget action can call: live sdk methods, plugins' RPC, navigate and composer",
          options: { grep: { type: "string", description: "Only lines containing this text." } },
          async run({ options }) {
            return { exitCode: 0, stdout: await catalog(options.grep) };
          },
        }),
        list: cliCommand({
          summary: "List widgets: scope/id, kind and title, producer or push, last error",
          options: { project: { ...projectOption, description: "Only this project's widgets (and the ones for every project). Omit for all." } },
          async run({ options }) {
            const entries = options.project ? await entriesFor(kv, await resolveProject(options.project, undefined)) : await listEntries(kv);
            return { exitCode: 0, stdout: entries.length ? entries.map(line).join("\n") + "\n" : "no widgets\n" };
          },
        }),
        remove: cliCommand({
          summary: "Remove a widget and its producer",
          options: { project: projectOption, id: idOption },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            if (!(await remove(project, checkId(options.id)))) throw new PluginCliError(`no widget ${project}/${options.id}`, { code: "not_found" });
            return { exitCode: 0, stdout: `removed ${project}/${options.id}\n` };
          },
        }),
      },
    }),
  );

  // Agents write the project's own widgets, such as a short state of the project, without a shell.
  bb.agents.registerTool({
    name: "project_widget_set",
    description:
      "Write a widget on this project's home card (the New thread screen); replaces its last data. Kinds: status {items:[{label,value?,detail?,tone?,action?,items?}]}, list {items:[{title,detail?,quietDetail?,time?,tone?,url?,action?}]}, kv {items:[{label,value,action?}]}, metrics {items:[{label,value,note?,tone?,action?}]}, markdown {text}, custom {renderer,value}. Tone: neutral|good|warn|bad|info. An action is {label?,confirm?,steps:[{call:'sdk.<area>.<method>'|'rpc.<plugin>.<method>'|'navigate.<method>'|'composer.<method>', args?}]}; see the project-widgets skill and `bb widgets actions`.",
    presentation: { label: { pending: "Updating a project widget", completed: "Updated a project widget" }},
    parameters: z.object({ id: z.string().regex(WIDGET_ID), widget: widgetDocSchema }),
    async execute({ id, widget }, { projectId }) {
      await push(projectId, id, widget);
      return `Widget ${id} updated on this project's card.`;
    },
  });
}
