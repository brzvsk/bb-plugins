import { SAMPLES as CONTENT } from "./kinds/content.samples";
import { SAMPLES as INCIDENTS } from "./kinds/incidents.samples";
import { SAMPLES as NUMBERS } from "./kinds/numbers.samples";
import { SAMPLES as PROGRESS } from "./kinds/progress.samples";
import { compose } from "./compose";
import type { WidgetDoc, WidgetView } from "./widget";

/** One kind in the components gallery: what it is for, and a sample document using its features. */
export type Sample = { kind: WidgetDoc["kind"]; what: string; doc: WidgetDoc };

/**
 * The built-in kinds as the components gallery shows them: each with what it is for and a sample
 * document that uses its features (groups, separators, actions, quiet details).
 */

const BASIC: Sample[] = [
  {
    kind: "status",
    what: "Health of things, a dot and a value per row. Problems stay on top with an action; the healthy rest folds into a group.",
    doc: {
      kind: "status",
      title: "Services",
      staleAfter: 600,
      data: {
        items: [
          { label: "Payments API", value: "502 · 2 min", tone: "bad", detail: "upstream timeout", action: compose("Find out why {{row.label}} fails and fix it.") },
          {
            label: "3 more healthy",
            tone: "good",
            items: [
              { label: "Web app", value: "38 ms", tone: "good" },
              { label: "Database", value: "12 ms", tone: "good" },
              { label: "Queue", value: "0 waiting", tone: "good" },
            ],
          },
          { separator: true },
          { label: "Last deploy", value: "today 10:42", tone: "good", detail: "v2.14.0" },
          {
            label: "Auto-restart",
            on: true,
            action: { label: "Pause the auto-restart automation", steps: [{ call: "rpc.automations.automations_pause", args: { projectId: "{{project.id}}", automationId: "auto_…" } }] },
          },
        ],
      },
    },
  },
  {
    kind: "list",
    what: "Things with a time: meetings, releases, deadlines. A quiet second line for secondary facts; separators group by day.",
    doc: {
      kind: "list",
      title: "Upcoming",
      data: {
        items: [
          { separator: true, label: "Today" },
          { title: "Design review", time: "14:00", detail: "Alex, Sam, Priya", quietDetail: true },
          { separator: true, label: "Tomorrow" },
          { title: "Release 2.15", time: "11:00", detail: "2 blockers open", quietDetail: true, tone: "warn", action: compose("Check the blockers for {{row.title}}.") },
        ],
      },
    },
  },
  {
    kind: "kv",
    what: "Facts as label and value: versions, owners, links between things.",
    doc: { kind: "kv", title: "Production", data: { items: [{ label: "Version", value: "v2.14.0" }, { label: "Deployed", value: "today 10:42" }, { label: "Unreleased", value: "3 commits" }] } },
  },
  {
    kind: "metrics",
    what: "A few numbers that matter, two per row, with a tone when one is off.",
    doc: { kind: "metrics", title: "Traffic", data: { items: [{ label: "active users", value: "1,284", tone: "good" }, { label: "errors / min", value: "7", tone: "warn", note: "usually under 3" }] } },
  },
  {
    kind: "markdown",
    what: "Free text an agent keeps: the state of the project, the current focus, a short note.",
    doc: { kind: "markdown", title: "Project notes", data: { text: "**Focus:** onboarding flow.\n\n- signup form shipped\n- email verification next" } },
  },
];

const byKind = new Map([...BASIC, ...NUMBERS, ...PROGRESS, ...INCIDENTS, ...CONTENT].map(s => [s.kind, s]));

/** The gallery's groups: kinds that answer the same kind of question sit together. */
export const GROUPS: { title: string; kinds: WidgetDoc["kind"][] }[] = [
  { title: "Status and health", kinds: ["status", "health", "pipeline", "findings", "board"] },
  { title: "Numbers and trends", kinds: ["metrics", "trend", "gauge", "chart", "segmented", "heatmap"] },
  { title: "Progress and limits", kinds: ["progress", "quota", "steps", "countdown"] },
  { title: "Time and events", kinds: ["list", "timeline", "calendar", "logs"] },
  { title: "Facts and content", kinds: ["kv", "table", "markdown", "image"] },
  { title: "Actions", kinds: ["launcher", "checklist"] },
];

/** Every built-in kind's sample, by group. */
export const BUILT_IN: { title: string; samples: Sample[] }[] = GROUPS.map(g => ({ title: g.title, samples: g.kinds.flatMap(k => byKind.get(k) ?? []) }));

/** A plate's view for a sample document: no producer, updated a minute ago. */
export function sampleView(id: string, doc: WidgetDoc, now: number): WidgetView {
  return { id, project: "catalog", doc, updatedAt: now - 60_000, error: null, errorAt: null, refreshable: false, running: false, schedule: null, createdAt: null, header: { time: true, refresh: true } };
}
