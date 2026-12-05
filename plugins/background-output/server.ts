import { defineRpcContract, type BbPluginApi } from "@get-bb/plugin-sdk";
import { z } from "zod";
import { findOutputFile } from "./rows";

export const rpcContract = defineRpcContract({
  output: {
    input: z.object({ threadId: z.string().min(1).max(200), description: z.string().min(1).max(2000) }),
    output: z.object({ path: z.string().nullable(), hostId: z.string().nullable() }),
  },
});

const TYPES = ["item/started", "item/completed", "item/backgroundTask/progress", "item/backgroundTask/completed"] as const;
const PAGE = 100;
const PAGES = 30;

export default function plugin(bb: BbPluginApi) {
  bb.rpc.register(rpcContract, {
    // Newest events first, a page at a time, until the task and the call that started it are in view.
    async output({ threadId, description }) {
      const events: Parameters<typeof findOutputFile>[0][number][] = [];
      let beforeSeq: string | undefined;
      let path: string | null = null;
      for (let page = 0; page < PAGES && !path; page++) {
        const result = await bb.sdk.threads.events.list({ threadId, types: [...TYPES], order: "desc", limit: String(PAGE), beforeSeq });
        const batch = result as unknown as typeof events;
        if (!batch.length) break;
        events.unshift(...[...batch].reverse());
        path = findOutputFile(events, description);
        beforeSeq = String(batch[batch.length - 1]!.seq);
        if (batch.length < PAGE) break;
      }
      if (!path) return { path: null, hostId: null };
      const thread = await bb.sdk.threads.get({ threadId });
      const environment = thread.environmentId ? await bb.sdk.environments.get({ environmentId: thread.environmentId }) : null;
      return { path, hostId: environment?.hostId ?? null };
    },
  });
}
