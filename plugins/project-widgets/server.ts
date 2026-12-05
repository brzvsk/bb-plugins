import { PluginCliError, cliCommand, defineCli, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { projectTag, rpcContract } from "./contract";
import { Producers, sleep } from "./producers";
import { entriesFor, listEntries, readEntry, removeEntry, toView, writeDoc, writeProducer, type Kv } from "./store";
import { ALL_PROJECTS, WIDGET_ID, describeIssues, producerSchema, sortViews, widgetDocSchema, type Entry, type Producer, type WidgetDoc } from "./widget";


/** How often the background timer looks for "always" producers that are due, and a watched card for its own. */
const TICK_MS = 1000;

export default function plugin(bb: BbPluginApi) {
  const kv: Kv = bb.storage.kv;
  const invalidate = (tags: string[]) => bb.rpc.experimental_invalidate(tags);
  const producers = new Producers(kv, invalidate);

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
    `${e.project}/${e.id}\t${e.doc ? `${e.doc.kind} "${e.doc.title}"` : "(no data yet)"}\t${e.updatedAt ? `updated ${new Date(e.updatedAt).toISOString()}` : "never updated"}\t${e.producer ? `${e.producer.when} every ${e.producer.every}s: ${e.producer.command}` : "push"}${e.producer?.refreshCommand ? `\trefresh: ${e.producer.refreshCommand}` : ""}${e.error ? `\terror: ${e.error}` : ""}`;

  bb.rpc.register(rpcContract, {
    async widgets({ projectId }) {
      const entries = await entriesFor(kv, projectId);
      return { widgets: sortViews(entries.map(e => toView(e, producers.isRunning(e)))) };
    },
    async refresh({ project, id }) {
      return { error: await refresh(project, id) };
    },
  });

  // Realtime while a card is on screen: its "watched" producers run only as long as someone reads them.
  bb.rpc.experimental_whileWatched("widgets", async (read, signal) => {
    if (!("input" in read)) return;
    const { projectId } = read.input as { projectId: string };
    while (!signal.aborted) {
      await producers.tickWatched(projectId).catch(error => bb.log.warn(`watched producers of ${projectId}: ${error}`));
      await sleep(TICK_MS, signal);
    }
  });

  bb.background.service("producers", {
    async start(signal) {
      while (!signal.aborted) {
        await producers.tickAlways().catch(error => bb.log.warn(`producers: ${error}`));
        await sleep(TICK_MS, signal);
      }
    },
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
            json: { type: "string", required: true, stdin: true, description: 'Widget document: {"kind","title","data",...}. Use --json-stdin to pipe one line (up to 16 KiB).' },
          },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            await push(project, checkId(options.id), parseDoc(options.json));
            return { exitCode: 0, stdout: `pushed ${project}/${options.id}\n` };
          },
        }),
        producer: cliCommand({
          summary: "Attach a command whose stdout is the widget document; the plugin runs it",
          options: {
            project: projectOption,
            id: idOption,
            command: { type: "string", required: true, description: "Shell command run by /bin/sh on the bb server's machine; prints one widget document as JSON." },
            refreshCommand: { type: "string", description: "Optional command for the card's Refresh; defaults to --command." },
            every: { type: "integer", min: 2, max: 7 * 24 * 3600, default: 60, description: "Seconds between runs (2 or more)." },
            when: { type: "enum", values: ["always", "watched"], default: "always", description: "always: on a timer; watched: only while the project's card is on screen." },
            timeout: { type: "integer", min: 1, max: 600, default: 30, description: "Seconds before a run is killed." },
          },
          async run({ options }, ctx) {
            const project = await resolveProject(options.project, ctx.projectId);
            const producer = producerSchema.parse({ command: options.command, refreshCommand: options.refreshCommand, every: options.every, when: options.when, timeout: options.timeout });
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
      "Write a widget on this project's home card (the New thread screen). Kinds: status {items:[{label,value?,detail?,tone?}]}, list {items:[{title,detail?,time?,tone?,url?}]}, kv {items:[{label,value}]}, metrics {items:[{label,value,note?,tone?}]}, markdown {text}. Tone: neutral|good|warn|bad|info. Replaces the widget's last data.",
    presentation: { label: { pending: "Updating a project widget", completed: "Updated a project widget" }},
    parameters: z.object({ id: z.string().regex(WIDGET_ID), widget: widgetDocSchema }),
    async execute({ id, widget }, { projectId }) {
      await push(projectId, id, widget);
      return `Widget ${id} updated on this project's card.`;
    },
  });
}
