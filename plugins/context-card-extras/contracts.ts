import { z } from "zod";

// A minimal client-side view of the bundled Git plugin's status method. Only the
// fields this plugin reads are declared; everything else passes through.

const gitStatusRow = z.looseObject({
  outcome: z.string(),
  workspace: z
    .looseObject({
      branch: z.looseObject({ currentBranch: z.string().nullable().optional() }).optional(),
      checkout: z.looseObject({ kind: z.string(), branchName: z.string().nullable().optional(), headSha: z.string().nullable().optional() }).optional(),
      mergeBase: z
        .looseObject({
          mergeBaseBranch: z.string().nullable().optional(),
          aheadCount: z.number().optional(),
          behindCount: z.number().optional(),
        })
        .nullable()
        .optional(),
    })
    .optional(),
});
export type GitStatusRow = z.infer<typeof gitStatusRow>;

export const gitContract = {
  status: {
    input: z.object({ keys: z.array(z.string()) }),
    output: z.record(z.string(), gitStatusRow),
  },
} as const;
