import { z } from "zod";
import { actionSchema, items, text, tone } from "../schema-base";

/** Data schemas of the content kinds; widget.ts wraps each in a widget document. */

/** What happened recently, newest first: one dot per event on a vertical line. Separators split days. */
export const timelineData = items(
  z
    .object({
      title: text(200).min(1),
      time: text(40).optional(),
      detail: text(300).optional(),
      tone: tone.optional(),
      action: actionSchema.optional(),
    })
    .strict(),
);

const tableColumn = z
  .object({
    label: text(40),
    /** Default: the first column left, the rest right (numbers). */
    align: z.enum(["left", "right"]).optional(),
    /** Monospace, for routes, ids, hashes. */
    mono: z.boolean().optional(),
  })
  .strict();
/** A cell: a plain value, or a value with a tone (`neutral` greys it). */
const tableCell = z.union([text(80), z.object({ value: text(80), tone: tone.optional() }).strict()]);

/** A few rows by a few columns under a header row; numbers aligned, cells toned, a row may act. */
export const tableData = z
  .object({
    columns: z.array(tableColumn).min(1).max(6),
    rows: z.array(z.object({ cells: z.array(tableCell).max(6), action: actionSchema.optional() }).strict()).max(50),
  })
  .strict();

/** An https URL, or a data: URL of a raster or SVG image (drawn by <img>, so an SVG's scripts never run). */
const IMAGE_SRC = /^(https:\/\/|data:image\/(png|jpeg|gif|webp|avif|svg\+xml)[;,])/;

/** One image, aspect kept: a screenshot, a preview, a chart export. */
export const imageData = z
  .object({
    src: z.string().max(400_000).regex(IMAGE_SRC, "an https: URL or a data:image/… URL"),
    alt: text(300).optional(),
    caption: text(200).optional(),
    /** A small label over the corner: the size, a version. */
    badge: text(40).optional(),
    /** Opened by a click on the image. */
    url: z.string().url().max(2000).regex(/^https?:\/\//, "an http(s) URL").optional(),
  })
  .strict();

/** Items to tick. The document is the truth: a click runs the item's action, never toggles locally. */
export const checklistData = items(
  z
    .object({
      label: text(200).min(1),
      done: z.boolean().optional(),
      /** A short state beside the item ("overdue"), coloured by `tone`. */
      note: text(40).optional(),
      tone: tone.optional(),
      owner: text(40).optional(),
      action: actionSchema.optional(),
    })
    .strict(),
);

/** A grid of buttons, three per row, each running its action. */
export const launcherData = z
  .object({
    items: z
      .array(
        z
          .object({
            label: text(40).min(1),
            /** A BB icon name ("Cloud", "Beaker", "FileText"); unknown names fall back to a generic glyph. */
            icon: z.string().regex(/^[A-Za-z0-9]{1,60}$/).optional(),
            tone: tone.optional(),
            action: actionSchema,
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict();
