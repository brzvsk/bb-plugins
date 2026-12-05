import { z } from "zod";
import { ALL_PROJECTS, WIDGET_ID, viewSchema } from "./widget";

/** Tags a card read depends on; a write to `project` refreshes these. */
export const projectTag = (project: string) => `widgets:${project}`;

export const rpcContract = {
  /** The widgets of a project's card: its own and the ones for every project. */
  widgets: {
    input: z.object({ projectId: z.string().min(1).max(200) }).strict(),
    output: z.object({ widgets: z.array(viewSchema) }),
    tags: ({ projectId }: { projectId: string }) => [projectTag(projectId), projectTag(ALL_PROJECTS)],
  },
  /** Runs one widget's producer now (the card's Refresh). */
  refresh: {
    input: z.object({ project: z.string().min(1).max(200), id: z.string().regex(WIDGET_ID) }).strict(),
    output: z.object({ error: z.string().nullable() }),
  },
};
