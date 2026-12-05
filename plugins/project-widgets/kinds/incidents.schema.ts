import { z } from "zod";
import { actionSchema, items, separator, text, tone } from "../schema-base";

/** Data schemas of the incidents kinds; widget.ts wraps each in a widget document. */

export const HEALTH_STATES = ["on-track", "at-risk", "off-track", "done"] as const;
/** A portfolio: each thing's state as a dot and a pill, its owner, due date and a note on a second line. */
export const healthData = items(
  z
    .object({
      label: text(120).min(1),
      state: z.enum(HEALTH_STATES),
      owner: text(60).optional(),
      due: text(40).optional(),
      note: text(200).optional(),
      action: actionSchema.optional(),
    })
    .strict(),
);

export const JOB_STATUSES = ["passed", "failed", "running", "queued", "skipped"] as const;
/** One CI run: what it builds, then its jobs with status and duration in seconds (so far, for a running job). */
export const pipelineData = z
  .object({
    branch: text(80).optional(),
    commit: text(40).optional(),
    message: text(200).optional(),
    /** The run's own status; by default derived from its jobs. */
    status: z.enum(JOB_STATUSES).optional(),
    jobs: z
      .array(
        z
          .object({
            label: text(80).min(1),
            status: z.enum(JOB_STATUSES),
            duration: z.number().min(0).max(7 * 24 * 3600).optional(),
            detail: text(300).optional(),
            action: actionSchema.optional(),
          })
          .strict(),
      )
      .max(50),
  })
  .strict();

export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
const count = z.number().int().min(0).max(1_000_000_000);
/** Alerts, errors, vulnerabilities: a count per severity, then a row per finding. */
export const findingsData = z
  .object({
    items: z
      .array(
        z.union([
          separator,
          z
            .object({
              severity: z.enum(SEVERITIES),
              title: text(200).min(1),
              location: text(200).optional(),
              /** How many times it happened, shown as "3×". */
              count: count.optional(),
              /** A short fact in the count's place ("in 19 d") when there is no count. */
              note: text(40).optional(),
              action: actionSchema.optional(),
            })
            .strict(),
        ]),
      )
      .max(50),
    /** The real totals per severity when the rows are only the top of a longer list; by default the rows are counted. */
    totals: z.object({ critical: count.optional(), high: count.optional(), medium: count.optional(), low: count.optional(), info: count.optional() }).strict().optional(),
  })
  .strict();

/** Kanban at a glance: a count per column; a column over its WIP limit is flagged. */
export const boardData = z
  .object({
    columns: z
      .array(
        z
          .object({
            label: text(40).min(1),
            count: count,
            /** WIP limit: above it the column turns warn. */
            limit: count.optional(),
            tone: tone.optional(),
            action: actionSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(6),
    /** Footer, left; by default names the columns over their limit. */
    note: text(120).optional(),
    /** Footer, right: a short fact such as "6 days left". */
    aside: text(40).optional(),
  })
  .strict();

export const LOG_LEVELS = ["debug", "info", "warn", "error"] as const;
/** The tail of a log, oldest first. */
export const logsData = z
  .object({
    lines: z
      .array(z.object({ time: text(40).optional(), level: z.enum(LOG_LEVELS).optional(), text: text(2000) }).strict())
      .max(200),
  })
  .strict();

/* Pure helpers the renderers use (here, not in the .tsx, so tests need no React). */

type Tone = z.infer<typeof tone>;

export const HEALTH: Record<(typeof HEALTH_STATES)[number], { tone: Tone; label: string }> = {
  "on-track": { tone: "good", label: "On track" },
  "at-risk": { tone: "warn", label: "At risk" },
  "off-track": { tone: "bad", label: "Off track" },
  done: { tone: "neutral", label: "Done" },
};

export const JOB_TONE: Record<(typeof JOB_STATUSES)[number], Tone> = { passed: "good", failed: "bad", running: "info", queued: "neutral", skipped: "neutral" };

/** The run's status: as given, else failed if a job failed, running if one runs or waits after a finished one, passed when all passed or were skipped. */
export function runStatus(data: z.infer<typeof pipelineData>): (typeof JOB_STATUSES)[number] {
  if (data.status) return data.status;
  const s = new Set(data.jobs.map(j => j.status));
  if (s.has("failed")) return "failed";
  if (s.has("running")) return "running";
  if (s.has("queued")) return s.has("passed") ? "running" : "queued";
  if (s.has("passed")) return "passed";
  return data.jobs.length ? "skipped" : "queued";
}

/** "18s", "2m 41s", "1h 02m". */
export function jobDuration(seconds: number): string {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, "0")}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}m`;
}

/** Each job's bar as a percent of the longest job; 0 without a duration. */
export function barWidths(jobs: { duration?: number }[]): number[] {
  const longest = Math.max(0, ...jobs.map(j => j.duration ?? 0));
  return jobs.map(j => (longest > 0 && j.duration ? Math.max(2, Math.round((j.duration / longest) * 100)) : 0));
}

export const SEVERITY: Record<(typeof SEVERITIES)[number], { tone: Tone; badge: string }> = {
  critical: { tone: "bad", badge: "CRIT" },
  high: { tone: "warn", badge: "HIGH" },
  medium: { tone: "neutral", badge: "MED" },
  low: { tone: "neutral", badge: "LOW" },
  info: { tone: "info", badge: "INFO" },
};

/** Non-zero counts per severity, most severe first: `totals` where given, else the rows counted. */
export function severityCounts(data: z.infer<typeof findingsData>): { severity: (typeof SEVERITIES)[number]; count: number }[] {
  return SEVERITIES.map(severity => ({
    severity,
    count: data.totals?.[severity] ?? data.items.filter(i => "severity" in i && i.severity === severity).length,
  })).filter(c => c.count > 0);
}

export const isOver = (c: { count: number; limit?: number }) => c.limit !== undefined && c.count > c.limit;

/** The board's footer note: the author's, else which columns are over their WIP limit. */
export function boardNote(data: z.infer<typeof boardData>): string | null {
  if (data.note) return data.note;
  const over = data.columns.filter(isOver);
  if (!over.length) return null;
  if (over.length === 1) return `${over[0]!.label} is over its limit of ${over[0]!.limit}`;
  return `${over.map(c => c.label).join(", ")} are over their limits`;
}
