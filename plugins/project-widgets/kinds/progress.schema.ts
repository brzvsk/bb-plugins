import { z } from "zod";
import { actionSchema, items, text, tone } from "../schema-base";

/** Data schemas of the progress kinds; widget.ts wraps each in a widget document. */

const amount = z.number().finite().min(0).max(1e15);
/** An ISO date-time; without an offset it is the viewer's local time. */
const isoTime = z.iso.datetime({ offset: true, local: true });
const isoDay = z.iso.date();

/** Jobs in flight: `done` of `total` (100 when absent, read as percent), an optional detail line with an ETA. */
export const progressData = items(
  z
    .object({
      label: text(120).min(1),
      done: amount,
      total: amount.positive().optional(),
      /** Replaces the computed "62%" / "41 / 60", e.g. "stalled · 1.2 / 3 GB". */
      value: text(80).optional(),
      detail: text(200).optional(),
      eta: text(60).optional(),
      tone: tone.optional(),
      action: actionSchema.optional(),
    })
    .strict(),
);

/** Used of a limit, with a warn mark; the tone follows the thresholds unless given. */
export const quotaData = items(
  z
    .object({
      label: text(120).min(1),
      used: amount,
      limit: amount.positive(),
      /** "GB", "tokens", or a currency sign ("$") that goes before the number. */
      unit: text(20).optional(),
      /** Replaces the computed "61 of 200 GB". */
      value: text(80).optional(),
      /** Percent of the limit where the mark sits and the tone turns warn; 80 when absent. */
      warnAt: z.number().min(1).max(100).optional(),
      /** Percent where the tone turns bad; 90 when absent. */
      badAt: z.number().min(1).max(1000).optional(),
      /** Left of the line under the bar, after the percent: "projected $590". */
      note: text(120).optional(),
      /** Right of the line under the bar: "resets Jan 1". */
      reset: text(60).optional(),
      tone: tone.optional(),
      action: actionSchema.optional(),
    })
    .strict(),
);

/** Time to a target, optionally the share of a span gone, and rows of other times shown relative to now. */
export const countdownData = z
  .object({
    target: isoTime,
    /** Shown under the boxes instead of the formatted target date. */
    label: text(80).optional(),
    /** Start of the span ending at the target; draws how much of it is gone. */
    start: isoTime.optional(),
    /** What the span is called: "sprint" → "sprint 62% gone". */
    span: text(40).optional(),
    /** What a passed target reads: "overdue" (bad) or "passed" (neutral, the default). */
    past: z.enum(["overdue", "passed"]).optional(),
    tone: tone.optional(),
    action: actionSchema.optional(),
    items: z
      .array(z.object({ label: text(120).min(1), at: isoTime, tone: tone.optional(), action: actionSchema.optional() }).strict())
      .max(10)
      .optional(),
  })
  .strict();

/** Stages of a process left to right; the first blocked stage's note (else the current one's) shows under them. */
export const stepsData = z
  .object({
    items: z
      .array(
        z
          .object({
            label: text(24).min(1),
            status: z.enum(["done", "current", "blocked", "pending"]).optional(),
            note: text(300).optional(),
            action: actionSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(8),
  })
  .strict();

/** A month with marked days and the next events listed under it. */
export const calendarData = z
  .object({
    /** `yyyy-mm`; the viewer's current month when absent. */
    month: z
      .string()
      .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
      .optional(),
    /** How many upcoming events to list under the grid; 3 when absent, 0 for none. */
    upcoming: z.number().int().min(0).max(10).optional(),
    events: z
      .array(z.object({ date: isoDay, title: text(120).min(1), time: text(20).optional(), tone: tone.optional(), action: actionSchema.optional() }).strict())
      .max(100),
  })
  .strict();
