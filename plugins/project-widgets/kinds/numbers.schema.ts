import { z } from "zod";

/** Data schemas of the numbers kinds; widget.ts wraps each in a widget document. Stubs until implemented. */
export const trendData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const gaugeData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const chartData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const segmentedData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
export const heatmapData = z.object({ items: z.array(z.object({ label: z.string().max(120) }).strict()).max(50) }).strict();
