import { z } from "zod";
import { ALL_PROJECTS, RENDERER_ID, WIDGET_ID, producerSchema, rendererSchema, viewSchema } from "./widget";

/** Tags a card read depends on; a write to `project` refreshes these. */
export const projectTag = (project: string) => `widgets:${project}`;
/** The settings page's read; every write refreshes it. */
export const OVERVIEW_TAG = "widgets:overview";
export const rendererTag = (name: string) => `renderer:${name}`;

/** A widget as the settings page shows it: where its data comes from and its last document. */
const settingsWidget = viewSchema.extend({ key: z.string(), producer: producerSchema.nullable() });

export const rpcContract = {
  /** The widgets of a project's card: its own and the ones for every project, in the author's order. */
  widgets: {
    input: z.object({ projectId: z.string().min(1).max(200) }).strict(),
    output: z.object({ widgets: z.array(viewSchema) }),
    tags: ({ projectId }: { projectId: string }) => [projectTag(projectId), projectTag(ALL_PROJECTS)],
  },
  shell: {
    input: z.object({ project: z.string().min(1).max(200).regex(/^[^/]+$/), id: z.string().regex(WIDGET_ID), name: z.string().regex(WIDGET_ID) }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  /** Runs one widget's producer now (the card's Refresh). */
  refresh: {
    input: z.object({ project: z.string().min(1).max(200), id: z.string().regex(WIDGET_ID) }).strict(),
    output: z.object({ error: z.string().nullable() }),
  },
  /** Everything for the settings page: widgets per project in card order, and the custom renderers. */
  overview: {
    input: z.null(),
    output: z.object({
      projects: z.array(z.object({ projectId: z.string(), name: z.string(), widgets: z.array(settingsWidget) })),
      renderers: z.array(rendererSchema.extend({ usedBy: z.array(z.string()) })),
    }),
    tags: () => [OVERVIEW_TAG],
  },
  /** The author's order of a project's card, as widget keys ("<scope>/<id>"). */
  setOrder: {
    input: z.object({ projectId: z.string().min(1).max(200), keys: z.array(z.string().max(300)).max(200) }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  /** What the author shows in one widget's header, by widget key ("<scope>/<id>"). */
  setHeader: {
    input: z.object({ key: z.string().min(3).max(300), time: z.boolean(), refresh: z.boolean() }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  /** The app's live action surfaces as the card sees them (navigate and composer exist only in the app). */
  reportSurfaces: {
    input: z.object({ sdk: z.array(z.string().max(200)).max(2000), navigate: z.array(z.string().max(200)).max(200), composer: z.array(z.string().max(200)).max(200) }).strict(),
    output: z.object({ ok: z.boolean() }),
  },
  /** One custom renderer's HTML, for the card's sandboxed frame. */
  renderer: {
    input: z.object({ name: z.string().regex(RENDERER_ID) }).strict(),
    output: z.object({ renderer: rendererSchema.nullable() }),
    tags: ({ name }: { name: string }) => [rendererTag(name)],
  },
};
