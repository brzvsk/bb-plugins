import { ALL_PROJECTS, entrySchema, rendererSchema, type Entry, type Producer, type Renderer, type WidgetDoc, type WidgetView, widgetKey } from "./widget";

export interface Kv {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix?: string): Promise<string[]>;
}

export const shellKey = (project: string, id: string) => "shell:" + widgetKey({ project, id });
const PREFIX = "w:";
const keyOf = (project: string, id: string) => `${PREFIX}${project}:${id}`;

function blank(project: string, id: string): Entry {
  return { id, project, doc: null, updatedAt: null, error: null, errorAt: null, producer: null, createdAt: Date.now() };
}

/**
 * A stored entry. When its document no longer fits the schema (the format moved on), the document is
 * dropped with a note and the widget, its producer and its place stay; the next run or push refills it.
 */
export function parseEntry(raw: unknown): Entry | null {
  const parsed = entrySchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  if (!raw || typeof raw !== "object" || !("doc" in raw)) return null;
  const kept = entrySchema.safeParse({ ...raw, doc: null, error: "the stored document no longer fits the widget format; the next update replaces it", errorAt: Date.now() });
  return kept.success ? kept.data : null;
}

export async function readEntry(kv: Kv, project: string, id: string): Promise<Entry | null> {
  return parseEntry(await kv.get<unknown>(keyOf(project, id)));
}

async function update(kv: Kv, project: string, id: string, change: (entry: Entry) => Entry): Promise<Entry> {
  const next = change((await readEntry(kv, project, id)) ?? blank(project, id));
  await kv.set(keyOf(project, id), next);
  return next;
}

/** A new document: replaces the last one and clears any producer error. */
export const writeDoc = (kv: Kv, project: string, id: string, doc: WidgetDoc, now: number) =>
  update(kv, project, id, e => ({ ...e, doc, updatedAt: now, error: null, errorAt: null }));

/** A failed producer run: the last good document stays, the card shows the error beside it. */
export const writeError = (kv: Kv, project: string, id: string, error: string, now: number) =>
  update(kv, project, id, e => ({ ...e, error: error.slice(0, 500), errorAt: now }));

export const writeProducer = (kv: Kv, project: string, id: string, producer: Producer | null) =>
  update(kv, project, id, e => ({ ...e, producer }));

export async function removeEntry(kv: Kv, project: string, id: string): Promise<boolean> {
  if (!(await readEntry(kv, project, id))) return false;
  await kv.delete(shellKey(project, id));
  await kv.delete(keyOf(project, id));
  await kv.delete(`${HEADER}${widgetKey({ project, id })}`);
  return true;
}

/** Every stored widget, or those of one scope ("*" included only when asked for). */
export async function listEntries(kv: Kv, project?: string): Promise<Entry[]> {
  const keys = await kv.list(project ? keyOf(project, "") : PREFIX);
  const entries = await Promise.all(keys.map(async key => parseEntry(await kv.get<unknown>(key))));
  return entries.filter((e): e is Entry => e !== null);
}

/** The widgets a project's card shows: its own and the ones for every project. */
export async function entriesFor(kv: Kv, projectId: string): Promise<Entry[]> {
  const [own, all] = await Promise.all([listEntries(kv, projectId), projectId === ALL_PROJECTS ? [] : listEntries(kv, ALL_PROJECTS)]);
  return [...own, ...all];
}

export function toView(entry: Entry, running: boolean, header: Header = SHOW_ALL): WidgetView {
  const { producer, ...rest } = entry;
  return { ...rest, refreshable: producer !== null, running, schedule: producer ? { every: producer.every } : null, header };
}

// What the author shows in a widget's header, by widget key ("<scope>/<id>"); absent = everything.
const HEADER = "header:";
export type Header = WidgetView["header"];
const SHOW_ALL: Header = { time: true, refresh: true };

export async function readHeader(kv: Kv, key: string): Promise<Header> {
  const raw = await kv.get<Partial<Header>>(`${HEADER}${key}`);
  return { time: raw?.time !== false, refresh: raw?.refresh !== false };
}

export async function writeHeader(kv: Kv, key: string, header: Header): Promise<void> {
  if (header.time && header.refresh) await kv.delete(`${HEADER}${key}`);
  else await kv.set(`${HEADER}${key}`, header);
}

/** Views of entries with their headers. */
export const viewsOf = (kv: Kv, entries: Entry[], running: (e: Entry) => boolean) =>
  Promise.all(entries.map(async e => toView(e, running(e), await readHeader(kv, widgetKey(e)))));

// The author's order of a project's card, as widget keys ("<scope>/<id>"); set from the settings page.
const ORDER = "order:";

export async function readOrder(kv: Kv, project: string): Promise<string[]> {
  const raw = await kv.get<unknown>(`${ORDER}${project}`);
  return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === "string").slice(0, 200) : [];
}

export const writeOrder = (kv: Kv, project: string, keys: string[]) => kv.set(`${ORDER}${project}`, keys.slice(0, 200));

// Custom renderers by name.
const RENDERER = "renderer:";

export async function readRenderer(kv: Kv, name: string): Promise<Renderer | null> {
  const parsed = rendererSchema.safeParse(await kv.get<unknown>(`${RENDERER}${name}`));
  return parsed.success ? parsed.data : null;
}

export const writeRenderer = (kv: Kv, renderer: Renderer) => kv.set(`${RENDERER}${renderer.name}`, renderer);

export async function removeRenderer(kv: Kv, name: string): Promise<boolean> {
  if (!(await readRenderer(kv, name))) return false;
  await kv.delete(`${RENDERER}${name}`);
  return true;
}

export async function listRenderers(kv: Kv): Promise<Renderer[]> {
  const keys = await kv.list(RENDERER);
  const all = await Promise.all(keys.map(key => kv.get<unknown>(key)));
  return all.map(raw => rendererSchema.safeParse(raw)).flatMap(p => (p.success ? [p.data] : []));
}


/**
 * One-time move of the order producers used to put in their documents (`doc.order`, now gone) into each
 * project's saved order, so cards keep their layout; the field is stripped so the documents parse again.
 */
export async function migrateDocOrder(kv: Kv): Promise<number> {
  const keys = await kv.list(PREFIX);
  const byProject = new Map<string, { key: string; order: number; title: string }[]>();
  let moved = 0;
  for (const key of keys) {
    const raw = await kv.get<Record<string, unknown>>(key);
    const doc = raw?.doc as Record<string, unknown> | null | undefined;
    if (!raw || !doc || !("order" in doc)) continue;
    const project = String(raw.project);
    const list = byProject.get(project) ?? [];
    list.push({ key: `${project}/${raw.id}`, order: typeof doc.order === "number" ? doc.order : 1e9, title: String(doc.title ?? "") });
    byProject.set(project, list);
    const { order: _drop, ...rest } = doc;
    await kv.set(key, { ...raw, doc: rest });
    moved++;
  }
  for (const [project, list] of byProject) {
    if ((await readOrder(kv, project)).length) continue;
    await writeOrder(kv, project, list.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title)).map(l => l.key));
  }
  return moved;
}
