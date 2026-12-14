import { z } from "zod";
import { trendData, gaugeData, chartData, segmentedData, heatmapData } from "./kinds/numbers.schema";
import { progressData, quotaData, countdownData, stepsData, calendarData } from "./kinds/progress.schema";
import { healthData, pipelineData, findingsData, boardData, logsData } from "./kinds/incidents.schema";
import { timelineData, tableData, imageData, checklistData, launcherData } from "./kinds/content.schema";

/**
 * A widget is a JSON document in one of a few kinds; the card draws it by kind. Whoever produces the
 * data (a script the plugin runs, the CLI, an HTTP push, an agent) only writes this document, so a new
 * source never needs a plugin change.
 */
export const KINDS = ["status", "list", "kv", "metrics", "markdown", "trend", "gauge", "chart", "segmented", "heatmap", "progress", "quota", "countdown", "steps", "calendar", "health", "pipeline", "findings", "board", "logs", "timeline", "table", "image", "checklist", "launcher", "custom"] as const;
export type Kind = (typeof KINDS)[number];

export * from "./schema-base";
import { RENDERER_ID, WIDGET_ID, actionSchema, items, text, tone, widgetActionSchema } from "./schema-base";

/**
 * A sign beside a widget's title, set by whoever writes the document (it knows the state):
 * a dot (`true` is blue), a count (plain without a tone; 0 shows nothing) or a bit of HTML drawn in
 * the same sandbox as custom renderers.
 */
export const badgeSchema = z.union([
  z.object({ dot: z.union([z.literal(true), tone]) }).strict(),
  z.object({ count: z.number().int().min(0).max(99999), tone: tone.optional() }).strict(),
  z.object({ html: text(4000).min(1) }).strict(),
]);
export type Badge = z.infer<typeof badgeSchema>;

const member = <K extends Kind, D extends z.ZodType>(kind: K, data: D) =>
  z
    .object({
      kind: z.literal(kind),
      title: text(80).min(1),
      data,
      /** Seconds after which the card greys the widget out: its source has stopped reporting. */
      staleAfter: z.number().int().min(1).max(7 * 24 * 3600).optional(),
      /** Header buttons that fill the composer with a prompt about the whole widget. */
      actions: z.array(widgetActionSchema).max(3).optional(),
      /** A sign beside the title, kept when the widget is folded; nothing when absent. */
      badge: badgeSchema.optional(),
    })
    .strict();

/**
 * Draws a switch in this state at the row's end. A click on it runs the row's `action` and then refreshes
 * the widget, so the producer reports the state the action left; the switch never flips on its own.
 */
const on = z.boolean().optional();

/**
 * A status row. A row with `items` is a group: it shows folded and opens on click to its own rows, for
 * the healthy rest that should not take room but stays one click away. Groups do not nest.
 */
const statusRow = z.object({ label: text(120).min(1), value: text(120).optional(), detail: text(300).optional(), tone: tone.optional(), on, action: actionSchema.optional() }).strict();

export const widgetDocSchema = z.discriminatedUnion("kind", [
  member("status", items(statusRow.extend({ items: z.array(statusRow).max(50).optional() }).strict())),
  member(
    "list",
    items(
      z
        .object({
          title: text(200).min(1),
          detail: text(300).optional(),
          /** Draws the detail line in a fainter grey, for secondary facts such as participants. */
          quietDetail: z.boolean().optional(),
          time: text(40).optional(),
          tone: tone.optional(),
          url: z.string().url().max(2000).optional(),
          on,
          action: actionSchema.optional(),
        })
        .strict(),
    )
      /** Each row with a url shows its site's favicon: for a list of links to different sites (bookmarks), not one site's records. */
      .extend({ favicons: z.boolean().optional() })
      .strict(),
  ),
  member("kv", items(z.object({ label: text(120).min(1), value: text(300).optional(), on, action: actionSchema.optional() }).strict())),
  member("metrics", items(z.object({ label: text(80).min(1), value: text(40), note: text(120).optional(), tone: tone.optional(), action: actionSchema.optional() }).strict())),
  member("markdown", z.object({ text: text(8000) }).strict()),
  member("trend", trendData),
  member("gauge", gaugeData),
  member("chart", chartData),
  member("segmented", segmentedData),
  member("heatmap", heatmapData),
  member("progress", progressData),
  member("quota", quotaData),
  member("countdown", countdownData),
  member("steps", stepsData),
  member("calendar", calendarData),
  member("health", healthData),
  member("pipeline", pipelineData),
  member("findings", findingsData),
  member("board", boardData),
  member("logs", logsData),
  member("timeline", timelineData),
  member("table", tableData),
  member("image", imageData),
  member("checklist", checklistData),
  member("launcher", launcherData),
  /** Drawn by an HTML renderer an agent registered (`bb widgets renderer set`), in a sandboxed frame; `value` is any JSON it reads (not a recursive schema: agent tool schemas must not recurse). */
  member("custom", z.object({ renderer: z.string().regex(RENDERER_ID), value: z.unknown() }).strict()),
]);
export type WidgetDoc = z.infer<typeof widgetDocSchema>;

/**
 * A script the plugin runs whose stdout is a widget document, while a card that shows it is on screen.
 * Work that must happen whether or not anyone looks belongs in a bb automation, not here.
 */
export const producerSchema = z.preprocess(
  // Producers stored before 1.0.0 carry `when`; every producer now runs only while watched.
  value => (value && typeof value === "object" && "when" in value ? (({ when: _, ...rest }) => rest)(value as Record<string, unknown>) : value),
  z
  .object({
    command: z.string().min(1).max(4000),
    /** Optional command for the card's Refresh; defaults to `command`. */
    refreshCommand: z.string().min(1).max(4000).optional(),
    /** Seconds between runs. */
    every: z.number().int().min(2).max(7 * 24 * 3600),
    timeout: z.number().int().min(1).max(600),
  })
  .strict(),
);
export type Producer = z.infer<typeof producerSchema>;

/** One stored widget: its last document, when it came, the last producer error, and its producer if the plugin runs one. */
export const entrySchema = z.object({
  id: z.string().regex(WIDGET_ID),
  project: z.string().min(1).max(200),
  doc: widgetDocSchema.nullable(),
  updatedAt: z.number().nullable(),
  error: z.string().max(500).nullable(),
  errorAt: z.number().nullable(),
  producer: producerSchema.nullable(),
  /** When the widget first appeared; a card lists unordered widgets oldest first. */
  createdAt: z.number().nullable().optional(),
});
export type Entry = z.infer<typeof entrySchema>;

/**
 * A custom renderer: one HTML document that draws `custom` widgets. It runs in an iframe with scripts
 * only (no same-origin, no network by CSP) and talks to the card through postMessage; see the skill.
 */
export const rendererSchema = z.object({
  name: z.string().regex(RENDERER_ID),
  html: z.string().min(1).max(200_000),
  description: z.string().max(300).optional(),
  /** A value to show the renderer with in the settings catalog. */
  sample: z.unknown().optional(),
  updatedAt: z.number(),
});
export type Renderer = z.infer<typeof rendererSchema>;

/** Widget key across scopes, as the user's order stores it. */
export const widgetKey = (v: { project: string; id: string }) => `${v.project}/${v.id}`;

/**
 * A card's order: the widgets in the project's saved order first, then the rest as they were added
 * (oldest first), so a new widget lands at the end until the author or an agent moves it.
 */
export function applyOrder<T extends { id: string; project: string; createdAt?: number | null }>(views: T[], order: readonly string[]): T[] {
  const rank = new Map(order.map((key, i) => [key, i]));
  const placed = views.filter(v => rank.has(widgetKey(v))).sort((a, b) => rank.get(widgetKey(a))! - rank.get(widgetKey(b))!);
  const rest = views
    .filter(v => !rank.has(widgetKey(v)))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || widgetKey(a).localeCompare(widgetKey(b)));
  return [...placed, ...rest];
}

/** What the card receives. */
export const viewSchema = entrySchema.omit({ producer: true }).extend({
  refreshable: z.boolean(),
  running: z.boolean(),
  /** How the widget updates itself, for the card's tooltip; null when only pushes update it. */
  schedule: z.object({ every: z.number() }).nullable(),
  /** What the author shows in this widget's header (Settings or `bb widgets header`); both on by default. */
  header: z.object({ time: z.boolean(), refresh: z.boolean() }),
});
export type WidgetView = z.infer<typeof viewSchema>;

/** Parses a producer's stdout: the whole output, or failing that its last non-empty line, as a widget document. */
export function parseProducerOutput(stdout: string): { ok: true; doc: WidgetDoc } | { ok: false; error: string } {
  const trimmed = stdout.trim();
  if (!trimmed) return { ok: false, error: "the command printed nothing" };
  const candidates = [trimmed, trimmed.split("\n").filter(l => l.trim()).at(-1)!];
  let last = "";
  for (const candidate of candidates) {
    let json: unknown;
    try {
      json = JSON.parse(candidate);
    } catch {
      last = "stdout is not JSON";
      continue;
    }
    const parsed = widgetDocSchema.safeParse(json);
    if (parsed.success) return { ok: true, doc: parsed.data };
    last = describeIssues(parsed.error);
  }
  return { ok: false, error: last };
}

export function describeIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map(issue => {
      const { path, message } = innermost(issue);
      return `${path.join(".") || "document"}: ${message}`;
    })
    .join("; ")
    .slice(0, 500);
}

type Issue = { path: PropertyKey[]; message: string; code?: string; errors?: Issue[][] };

/** An item that is neither a separator nor valid fails as a union; name what is wrong in the item branch, not "Invalid input". */
function innermost(issue: Issue): { path: PropertyKey[]; message: string } {
  if (issue.code !== "invalid_union" || !issue.errors?.length) return issue;
  const item = issue.errors.at(-1)!;
  if (!item.length) return issue;
  const inner = innermost(item[0]!);
  return { path: [...issue.path, ...inner.path], message: inner.message };
}

/** True when the widget's data is older than its `staleAfter`. */
export function isStale(view: Pick<WidgetView, "doc" | "updatedAt">, now: number): boolean {
  const after = view.doc?.staleAfter;
  return !!after && view.updatedAt !== null && now - view.updatedAt > after * 1000;
}

/** The `{{source}}` block: where a click came from and the row's own data, for prompts. */
export function sourceText(source: { project: string; widget: string; updatedAt: number | null; row?: string[]; error?: string | null }): string {
  const when = source.updatedAt ? new Date(source.updatedAt).toLocaleString(undefined, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : null;
  const head = `— from the ${source.widget} widget (${source.project})${when ? `, data of ${when}` : ""} —`;
  return [head, ...(source.row ?? []), ...(source.error ? [`source error: ${source.error}`] : [])].filter(l => l.trim()).join("\n");
}

/** The words of a row a prompt should carry, in reading order. */
export function rowText(item: Record<string, unknown>): string[] {
  const pick = (k: string) => (typeof item[k] === "string" && item[k] ? String(item[k]) : null);
  const first = [pick("label") ?? pick("title"), pick("value") ?? pick("time")].filter(Boolean).join(": ");
  return [first, pick("detail"), pick("note")].filter((l): l is string => !!l);
}

/** A duration in the largest units that read naturally: "20 s", "15 min", "1 h 30 min", "2 days". */
export function humanDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) {
    const h = Math.floor(seconds / 3600);
    const m = Math.round((seconds % 3600) / 60);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  const d = Math.round(seconds / 86400);
  return `${d} ${d === 1 ? "day" : "days"}`;
}

/** The time's tooltip: when the data came, how the widget updates itself, and when it counts as stale. */
export function updateHint(view: Pick<WidgetView, "updatedAt" | "schedule" | "doc">): string {
  const lines: string[] = [];
  if (view.updatedAt) lines.push(`Updated ${new Date(view.updatedAt).toLocaleString(undefined, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`);
  if (view.schedule) {
    lines.push(`Refreshes itself every ${humanDuration(view.schedule.every)} while this card is on screen.`);
  } else {
    lines.push("Updates when its source sends new data.");
  }
  if (view.doc?.staleAfter) lines.push(`Greys out after ${humanDuration(view.doc.staleAfter)} without new data.`);
  return lines.join("\n");
}
