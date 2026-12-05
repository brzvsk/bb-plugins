import { z } from "zod";

/** Data schemas of the incidents kinds; widget.ts wraps each in a widget document. Stubs until implemented. */
export const healthData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const pipelineData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const findingsData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const boardData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const logsData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
