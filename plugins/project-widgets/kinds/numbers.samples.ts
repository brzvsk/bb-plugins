import { compose } from "../compose";
import type { Sample } from "../catalog";

/** A 12-week activity sample ending today (same pattern every time): quieter weekends, one quiet week, a streak of at least 9 days. */
function commits(): Record<string, number> {
  const days: Record<string, number> = {};
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const now = new Date();
  const end = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  for (let i = 0; i < 82; i++) {
    const at = new Date(end - i * 86_400_000);
    const weekend = at.getUTCDay() === 0 || at.getUTCDay() === 6;
    let v = rnd() * 6;
    if (weekend) v *= 0.4;
    if (i >= 45 && i < 52) v *= 0.15;
    const count = i < 9 ? Math.max(1, Math.round(v)) : Math.round(v);
    if (count) days[at.toISOString().slice(0, 10)] = count;
  }
  return days;
}

/** Gallery samples of the numbers kinds. */
export const SAMPLES: Sample[] = [
  {
    kind: "trend",
    what: "A metric with its direction: the value, the change against the previous period, and a sparkline.",
    doc: {
      kind: "trend",
      title: "Signups",
      data: {
        value: "1,284",
        delta: "▲ 12.4%",
        tone: "good",
        vs: "vs last week",
        series: [150, 171, 166, 188, 179, 196, 234],
        previous: [140, 152, 148, 160, 158, 150, 155],
        start: "Nov 29",
        end: "Dec 5",
        action: compose("Explain what drove the change in signups ({{row.text}})."),
      },
    },
  },
  {
    kind: "gauge",
    what: "One number against a range, coloured by warn and bad thresholds marked on the dial.",
    doc: {
      kind: "gauge",
      title: "Error budget",
      data: { value: 73, unit: "%", label: "remaining · 30-day window", warn: 25, bad: 10, better: "high" },
    },
  },
  {
    kind: "chart",
    what: "A small series as bars, a line or an area; several named series, stacked bars and a reference line such as an average.",
    doc: {
      kind: "chart",
      title: "Deploys per day",
      data: {
        type: "bar",
        stacked: true,
        series: [
          { name: "production", values: [3, 5, 2, 6, 4, 0, 1, 4, 7, 5, 6, 3, 8, 5], tone: "info" },
          { name: "staging", values: [2, 3, 3, 2, 4, 1, 0, 3, 2, 4, 3, 2, 3, 2], tone: "neutral" },
        ],
        labels: ["Nov 22", "Nov 23", "Nov 24", "Nov 25", "Nov 26", "Nov 27", "Nov 28", "Nov 29", "Nov 30", "Dec 1", "Dec 2", "Dec 3", "Dec 4", "Dec 5"],
        reference: { value: 4.6, label: "avg 4.6 / day" },
      },
    },
  },
  {
    kind: "segmented",
    what: "Shares of one whole: a stacked bar and a legend row per part with its value and percent.",
    doc: {
      kind: "segmented",
      title: "Test suite · 1,468 tests",
      data: {
        items: [
          { label: "Passed", value: 1412, tone: "good" },
          { label: "Flaky", value: 12, tone: "warn" },
          { label: "Failed", value: 6, tone: "bad", action: compose("Look into the {{row.value}} failed tests and fix them.") },
          { label: "Skipped", value: 38, tone: "neutral" },
        ],
      },
    },
  },
  {
    kind: "heatmap",
    what: "Activity per day over up to 26 weeks: rhythm, gaps and streaks, with the total and the current streak.",
    doc: { kind: "heatmap", title: "Commits", data: { days: commits(), weeks: 12, unit: "commits" } },
  },
];
