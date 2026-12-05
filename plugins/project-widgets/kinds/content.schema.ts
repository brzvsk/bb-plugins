import { z } from "zod";

/** Data schemas of the content kinds; widget.ts wraps each in a widget document. Stubs until implemented. */
export const timelineData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const tableData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const imageData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const checklistData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const launcherData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
