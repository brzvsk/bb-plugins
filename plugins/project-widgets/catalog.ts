import type { WidgetDoc, WidgetView } from "./widget";

/**
 * The built-in kinds as the settings catalog shows them: each with what it is for and a sample
 * document that uses its features (groups, separators, actions, quiet details).
 */
const compose = (prompt: string) => ({
  steps: [{ call: "composer.insert", args: [`${prompt}\n\n{{source}}`, { at: "end", block: true }] }, { call: "composer.focus" }],
});

export const BUILT_IN: { kind: WidgetDoc["kind"]; what: string; doc: WidgetDoc }[] = [
  {
    kind: "status",
    what: "Health of things: a dot and a value per row. Problems stay on top with an action; the healthy rest folds into a group.",
    doc: {
      kind: "status",
      title: "Бэкапы",
      staleAfter: 3600,
      data: {
        items: [
          { label: "nona-lab", value: "сбой · 30.11 11:00", tone: "bad", detail: "exit 75", action: compose("Разберись, почему падает бэкап {{row.label}}.") },
          {
            label: "Остальные 3 в порядке",
            tone: "good",
            items: [
              { label: "creators-crm", value: "05.12 10:35", tone: "good" },
              { label: "share", value: "03.12 13:11", tone: "good" },
              { label: "cockpit", value: "29.11 13:07", tone: "good" },
            ],
          },
          { separator: true },
          { label: "Снимок", value: "29.11 13:00", tone: "good", detail: "целостность ок" },
        ],
      },
    },
  },
  {
    kind: "list",
    what: "Events with a time: calls, releases, deadlines. Secondary facts go on a quiet second line; separators group by day.",
    doc: {
      kind: "list",
      title: "Звонки",
      data: {
        items: [
          { separator: true, label: "Сегодня" },
          { title: "Созвон с провайдером", time: "14:00", detail: "runet · Коля, Паша", quietDetail: true },
          { separator: true, label: "Пн" },
          { title: "Ретро", time: "11:00", detail: "без проекта · Коля, Миша", quietDetail: true, tone: "warn", action: compose("Привяжи этот звонок к проекту.") },
        ],
      },
    },
  },
  {
    kind: "kv",
    what: "Facts as label and value: versions, owners, links between things.",
    doc: { kind: "kv", title: "Прод", data: { items: [{ label: "Версия", value: "e4824f31614c" }, { label: "Выкачен", value: "05.12 01:00, поезд" }, { label: "В main без деплоя", value: "1 коммит" }] } },
  },
  {
    kind: "metrics",
    what: "A few numbers that matter, two per row, with a tone when one is off.",
    doc: { kind: "metrics", title: "Трафик", data: { items: [{ label: "пользователей онлайн", value: "1 284", tone: "good" }, { label: "ошибок / мин", value: "7", tone: "warn", note: "норма до 3" }] } },
  },
  {
    kind: "markdown",
    what: "Free text an agent keeps: the state of the project, a focus, a short note.",
    doc: { kind: "markdown", title: "Состояние проекта", data: { text: "**Фокус:** виджеты на главной проекта.\n\n- настройки и каталог\n- действия как вызовы BB" } },
  },
];

/** A plate's view for a sample document: no producer, updated a minute ago. */
export function sampleView(id: string, doc: WidgetDoc, now: number): WidgetView {
  return { id, project: "catalog", doc, updatedAt: now - 60_000, error: null, errorAt: null, refreshable: false, running: false, schedule: null, createdAt: null };
}
