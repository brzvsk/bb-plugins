import { compose } from "../compose";
import type { Sample } from "../catalog";


/** Gallery samples of the incidents kinds. */
export const SAMPLES: Sample[] = [
  {
    kind: "health",
    what: "A portfolio: each project's state as a dot and a pill, with owner, due date and a note under it.",
    doc: {
      kind: "health",
      title: "Projects",
      data: {
        items: [
          { label: "Data warehouse migration", state: "off-track", owner: "Marco", due: "Dec 12", note: "3 days slipped", action: compose("Find out what blocks {{row.label}} and how to recover the date.") },
          { label: "Mobile app 3.0", state: "at-risk", owner: "Lena", due: "Dec 20" },
          { label: "Checkout redesign", state: "on-track", owner: "Priya", due: "Dec 18" },
          { label: "Docs portal", state: "on-track", owner: "Sam", due: "Jan 15" },
          { label: "SSO for admins", state: "done", owner: "Alex", note: "shipped Nov 28" },
        ],
      },
    },
  },
  {
    kind: "pipeline",
    what: "One CI run: what it builds, then each job with its status and duration; the failing job opens a prompt.",
    doc: {
      kind: "pipeline",
      title: "CI · main #1842",
      actions: [{ label: "Re-run", ...compose("Re-run CI for main #1842 and watch it.") }],
      data: {
        branch: "main",
        commit: "a1b2c3d",
        message: "fix: retry webhooks on 502",
        jobs: [
          { label: "lint", status: "passed", duration: 18 },
          { label: "unit tests", status: "passed", duration: 161 },
          { label: "e2e · checkout", status: "failed", duration: 243, detail: "checkout.spec.ts: timed out waiting for /pay", action: compose("Find out why the {{row.label}} job failed and fix it.") },
          { label: "build image", status: "running", duration: 72 },
          { label: "deploy staging", status: "queued" },
        ],
      },
    },
  },
  {
    kind: "findings",
    what: "Alerts, errors, vulnerabilities: counts by severity, then each finding with where it is and how often.",
    doc: {
      kind: "findings",
      title: "Findings",
      data: {
        totals: { critical: 1, high: 2, medium: 4 },
        items: [
          { severity: "critical", title: "Session token logged in plain text", location: "src/auth/session.ts:88", count: 3, action: compose("Fix: {{row.title}} at {{row.location}}.") },
          { severity: "high", title: "lodash 4.17.15 · prototype pollution", location: "package-lock.json · fix: 4.17.21" },
          { severity: "high", title: "Unhandled webhook rejection", location: "workers/webhooks.ts:132", count: 41 },
          { severity: "medium", title: "TLS cert for api.example.com expires", note: "in 19 d" },
        ],
      },
    },
  },
  {
    kind: "board",
    what: "A kanban at a glance: a count per column, a column over its WIP limit flagged.",
    doc: {
      kind: "board",
      title: "Sprint 24",
      data: {
        columns: [
          { label: "Backlog", count: 18 },
          { label: "Todo", count: 7 },
          { label: "Doing", count: 5, limit: 4, action: compose("Five things are in progress against a limit of four. Which should we finish or park first?") },
          { label: "Review", count: 3, limit: 4 },
          { label: "Done", count: 21, tone: "good" },
        ],
        aside: "6 days left",
      },
    },
  },
  {
    kind: "logs",
    what: "The last lines of a log in monospace, warnings and errors highlighted; the full line on hover.",
    doc: {
      kind: "logs",
      title: "api · tail",
      actions: [{ label: "Explain errors", ...compose("Explain the errors in the api log tail and what to do about them.") }],
      data: {
        lines: [
          { time: "10:44:02", level: "info", text: "GET /orders/8812 200 41ms" },
          { time: "10:44:05", level: "warn", text: "pool 18/20 connections busy" },
          { time: "10:44:07", level: "info", text: "POST /login 200 198ms" },
          { time: "10:44:09", level: "error", text: "stripe: upstream timeout after 10000ms (POST https://api.stripe.com/v1/payment_intents, attempt 3 of 3)" },
          { time: "10:44:09", level: "error", text: "POST /checkout 502 10.02s" },
          { time: "10:44:12", level: "info", text: "job sync-catalog done in 3.4s" },
          { time: "10:44:15", level: "debug", text: "cache hit ratio 0.93" },
          { time: "10:44:15", level: "info", text: "GET /search?q=lamp 200 612ms" },
        ],
      },
    },
  },
];
