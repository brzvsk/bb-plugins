import { z } from "zod";

// Minimal client-side view of the bundled Automations plugin's `automations_list`
// RPC. Only the fields this plugin reads are declared; everything else passes through.
const automation = z.looseObject({
  id: z.string(),
  projectId: z.string(),
  name: z.string(),
  enabled: z.boolean().optional(),
  nextRunAt: z.number().nullable().optional(),
  /** The thread an agent automation re-prompts; per-run automations have none. "script" runs a script. */
  execution: z.looseObject({ targetThreadId: z.string().nullable().optional(), mode: z.string().optional() }).optional(),
  /** "once" for a one-off run, "schedule" for a recurring one. */
  trigger: z.looseObject({ triggerType: z.string().optional(), cron: z.string().optional(), timezone: z.string().optional(), runAt: z.number().optional() }).optional(),
  lastRunThreadId: z.string().nullable().optional(),
  lastRunAt: z.number().nullable().optional(),
  createdAt: z.number().nullable().optional(),
  lastRunStatus: z.string().nullable().optional(),
  problem: z.string().optional(),
});
export type Automation = z.infer<typeof automation>;

export const automationsContract = {
  automations_list: {
    input: z.object({ projectId: z.string() }),
    output: z.array(automation),
  },
  /** Every automation with its project, for the home screen's schedule. */
  automations_overview: {
    input: z.null(),
    output: z.looseObject({
      automations: z.array(z.looseObject({ automation, project: z.looseObject({ id: z.string(), name: z.string() }) })),
    }),
  },
} as const;

// The bundled thread list's preferences; only the quick actions its rows show.
export const threadListContract = {
  listPreferences: {
    input: z.null(),
    output: z.looseObject({
      preferences: z.looseObject({
        rowActions: z.array(z.string()).optional(),
        /** Group order in the sidebar, e.g. "pinned", "project:<id>", "threads". */
        sectionOrder: z.array(z.string()).optional(),
        /** Groups the author hid from the sidebar, e.g. "project:<id>". */
        hiddenGroups: z.array(z.string()).optional(),
      }),
    }),
  },
} as const;

/** The thread list's preference write: Project Home reorders the projects through `sectionOrder`. */
export const threadListWriteContract = {
  setPreference: { input: z.object({ key: z.string(), value: z.unknown() }), output: z.looseObject({}) },
} as const;

const automationRef = z.object({ projectId: z.string(), automationId: z.string() });

/** The bundled Automations plugin's write methods this plugin calls from schedule rows. */
export const automationActionsContract = {
  automations_pause: { input: automationRef, output: z.looseObject({}) },
  automations_resume: { input: automationRef, output: z.looseObject({}) },
} as const;

/** The bundled Automations plugin's create method, for snoozing a thread into a one-off run. */
export const snoozeContract = {
  automations_create: {
    input: z.object({
      projectId: z.string(),
      name: z.string(),
      enabled: z.boolean(),
      trigger: z.object({ triggerType: z.literal("once"), runAt: z.number() }),
      execution: z.object({
        mode: z.literal("agent"),
        prompt: z.string(),
        providerId: z.string(),
        model: z.string(),
        reasoningLevel: z.string(),
        permissionMode: z.string(),
        environment: z.object({ type: z.literal("project-default") }),
        targetThreadId: z.string(),
      }),
      origin: z.literal("app"),
    }),
    output: z.looseObject({}),
  },
} as const;

/** The bundled Automations plugin's update method, for moving a run to another day or time. */
export const rescheduleContract = {
  automations_update: {
    input: z.object({
      projectId: z.string(),
      automationId: z.string(),
      trigger: z.union([
        z.object({ triggerType: z.literal("once"), runAt: z.number() }),
        z.object({ triggerType: z.literal("schedule"), cron: z.string(), timezone: z.string() }),
      ]),
    }),
    output: z.looseObject({}),
  },
} as const;
