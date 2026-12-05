import { compose } from "../compose";
import type { Sample } from "../catalog";
import { dayKey } from "./progress.math";


const MIN = 60_000;
const DAY = 86_400_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();
const day = (offset: number) => dayKey(new Date(Date.now() + offset * DAY));
/** A local date `offset` days ahead at `hour`:00, as an ISO time. */
const dayAt = (offset: number, hour: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

/** Gallery samples of the progress kinds; times are relative to when the gallery loads, so they stay ahead. */
export const SAMPLES: Sample[] = [
  {
    kind: "progress",
    what: "Long-running work: how far each job is, with an ETA, or a stall flagged with a tone.",
    doc: {
      kind: "progress",
      title: "In flight",
      data: {
        items: [
          { label: "DB migration", done: 62, detail: "4.1M of 6.6M rows", eta: "~18 min left" },
          { label: "Backlog cleanup", done: 41, total: 60, tone: "good" },
          { label: "Asset upload", done: 1.2, total: 3, value: "stalled · 1.2 / 3 GB", tone: "warn", action: compose("Find out why the {{row.label}} stalled and restart it.") },
        ],
      },
    },
  },
  {
    kind: "quota",
    what: "Used of a limit (money, tokens, disk) with a warn mark at 80%; the tone follows the thresholds.",
    doc: {
      kind: "quota",
      title: "Limits",
      data: {
        items: [
          { label: "Cloud spend", used: 462, limit: 500, unit: "$", note: "projected $590", reset: "resets Jan 1", action: compose("Find what drives {{row.label}} up ({{row.value}}) and how to cut it.") },
          { label: "LLM tokens", used: 8.2, limit: 10, value: "8.2M of 10M", reset: "resets in 9 days" },
          { label: "Disk · db-01", used: 61, limit: 200, unit: "GB" },
        ],
      },
    },
  },
  {
    kind: "countdown",
    what: "Time left to a deadline or a scheduled run, with how much of the span is gone; past targets read overdue.",
    doc: {
      kind: "countdown",
      title: "Checkout launch",
      data: {
        target: dayAt(12, 9),
        start: at(-20 * DAY),
        span: "sprint",
        past: "overdue",
        items: [
          { label: "Next backup run", at: at(41 * MIN), tone: "info" },
          { label: "Code freeze", at: at(5 * DAY), tone: "warn", action: compose("List what still has to land before {{row.label}} ({{row.value}}).") },
        ],
      },
    },
  },
  {
    kind: "steps",
    what: "Where a process stands: stages done, current, blocked or ahead, with the blocker's note under them.",
    doc: {
      kind: "steps",
      title: "Release 2.15",
      data: {
        items: [
          { label: "Freeze", status: "done" },
          { label: "QA", status: "done" },
          { label: "Security", status: "blocked", note: "waiting for sign-off on the token rotation change.", action: compose("Unblock the {{row.label}} stage of Release 2.15: {{row.detail}}") },
          { label: "Staging" },
          { label: "Prod" },
        ],
      },
    },
  },
  {
    kind: "calendar",
    what: "A month with marked dates (today highlighted) and the next events listed under it.",
    doc: {
      kind: "calendar",
      title: "This month",
      data: {
        events: [
          { date: day(-3), title: "Sprint planning", tone: "neutral" },
          { date: day(4), title: "Release 2.15", time: "11:00", tone: "info" },
          { date: day(10), title: "Cert renewal", tone: "warn" },
          { date: day(13), title: "Checkout launch", time: "09:00", tone: "bad", action: compose("What is left before {{row.title}} ({{row.value}})?") },
        ],
      },
    },
  },
];
