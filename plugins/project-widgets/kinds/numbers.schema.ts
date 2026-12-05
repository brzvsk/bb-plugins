import { z } from "zod";
import { actionSchema, text, tone } from "../schema-base";

/** Data schemas of the numbers kinds; widget.ts wraps each in a widget document. */

const num = z.number();
/** A short series of numbers, oldest first. */
const series = z.array(num).max(200);
/** A calendar day, `YYYY-MM-DD`. */
export const DAY = /^\d{4}-\d{2}-\d{2}$/;
const day = z.string().regex(DAY);

/** A metric with its direction: the value, a delta against the previous period, and a sparkline. */
export const trendData = z
  .object({
    /** The number as it should read: "1,284", "$4.2k", "212 ms". */
    value: text(40).min(1),
    /** The change, as it should read: "▲ 12.4%", "+38", "−2 ms". */
    delta: text(40).optional(),
    /** The delta's and the line's colour: good when the change is welcome, bad when not. */
    tone: tone.optional(),
    /** What the delta compares with: "vs last week". */
    vs: text(60).optional(),
    /** The sparkline, oldest first. */
    series: series.min(2),
    /** The previous period's line, drawn dashed behind the current one. */
    previous: series.optional(),
    /** Labels under the sparkline's ends: "Nov 29", "Dec 5". */
    start: text(24).optional(),
    end: text(24).optional(),
    action: actionSchema.optional(),
  })
  .strict();

/** One number on a min..max dial, with optional warn and bad thresholds. */
export const gaugeData = z
  .object({
    value: num,
    min: num.optional(),
    max: num.optional(),
    /** Appended to the value: "%", " ms", " GB". */
    unit: text(12).optional(),
    /** The line under the value: "remaining · 30-day window". */
    label: text(80).optional(),
    /** Where the dial turns warn and bad; marked on the arc. */
    warn: num.optional(),
    bad: num.optional(),
    /** Which end is healthy. Default: high when warn > bad, else low (load, latency). */
    better: z.enum(["high", "low"]).optional(),
    /** Forces the colour instead of deriving it from the thresholds. */
    tone: tone.optional(),
    action: actionSchema.optional(),
  })
  .strict()
  .refine(d => (d.max ?? 100) > (d.min ?? 0), { message: "max must be greater than min", path: ["max"] });

/** A small bar, line or area chart of one or more named series. */
export const chartData = z
  .object({
    type: z.enum(["bar", "line", "area"]).optional(),
    series: z
      .array(z.object({ name: text(40).min(1), values: series.min(1), tone: tone.optional() }).strict())
      .min(1)
      .max(5),
    /** One label per point, oldest first: tooltips use each, the axis shows the first and the last. */
    labels: z.array(text(24)).max(200).optional(),
    /** Bars of the series on top of each other instead of side by side. */
    stacked: z.boolean().optional(),
    /** A dashed line across, such as an average or a target; its label joins the legend. */
    reference: z.object({ value: num, label: text(40).optional() }).strict().optional(),
    /** Appended to values in tooltips: " ms", "%". */
    unit: text(12).optional(),
  })
  .strict();

/** Shares of one whole: a stacked bar and a legend row per part. */
export const segmentedData = z
  .object({
    items: z
      .array(
        z
          .object({
            label: text(80).min(1),
            value: num.min(0),
            /** How the value reads, if not the plain number: "4.2 GB". */
            display: text(40).optional(),
            tone: tone.optional(),
            action: actionSchema.optional(),
          })
          .strict(),
      )
      .min(1)
      .max(12),
    /** The whole, when it is more than the parts listed; the rest of the bar stays empty. */
    total: num.positive().optional(),
  })
  .strict();

/** Activity per day over up to 26 weeks, as a grid of weeks. */
export const heatmapData = z
  .object({
    /** Counts per day: `{"2026-12-05": 3}` or `[{date, count}]`. Days left out count as zero. */
    days: z.union([
      z.record(day, num.min(0)).refine(r => Object.keys(r).length <= 400, { message: "at most 400 days" }),
      z.array(z.object({ date: day, count: num.min(0) }).strict()).max(400),
    ]),
    /** The last day shown; default today. */
    end: day.optional(),
    /** Weeks shown, 1–26; default the span of the data, at least 12. */
    weeks: z.number().int().min(1).max(26).optional(),
    /** What is counted, for the footer and tooltips: "commits". */
    unit: text(30).optional(),
    /** The cells' colour; default good. */
    tone: tone.optional(),
  })
  .strict();
