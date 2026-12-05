import { z } from "zod";

/** Data schemas of the progress kinds; widget.ts wraps each in a widget document. Stubs until implemented. */
export const progressData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const quotaData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const countdownData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const stepsData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const calendarData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
