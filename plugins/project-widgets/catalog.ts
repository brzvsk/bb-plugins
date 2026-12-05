import type { WidgetDoc, WidgetView } from "./widget";

/**
 * The built-in kinds as the components gallery shows them: each with what it is for and a sample
 * document that uses its features (groups, separators, actions, quiet details).
 */
const compose = (prompt: string) => ({
  steps: [{ call: "composer.insert", args: [`${prompt}\n\n{{source}}`, { at: "end", block: true }] }, { call: "composer.focus" }],
});

export const BUILT_IN: { kind: WidgetDoc["kind"]; what: string; doc: WidgetDoc }[] = [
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

/** A plate's view for a sample document: no producer, updated a minute ago. */
export function sampleView(id: string, doc: WidgetDoc, now: number): WidgetView {
  return { id, project: "catalog", doc, updatedAt: now - 60_000, error: null, errorAt: null, refreshable: false, running: false, schedule: null, createdAt: null };
}
