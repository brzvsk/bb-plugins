import type { BbPluginApi } from "@get-bb/plugin-sdk";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { appendLog, sweep, type LogEntry } from "./reaper";

// Archiving is reversible for 30 seconds and the agent runtime needs a moment to stop.
const DELAY_MS = 2 * 60 * 1000;
const LOG_NAME = "cleanup.jsonl";

export default function plugin(bb: BbPluginApi) {
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  let queue: Promise<unknown> = Promise.resolve();
  const logFile = () => join(bb.storage.experimental_directory(), LOG_NAME);

  async function storageRoot(threadId: string): Promise<string | null> {
    const location = await bb.sdk.threads.storageLocation({ threadId });
    const root = basename(location.storageRootPath) === threadId ? location.storageRootPath : join(location.storageRootPath, threadId);
    return existsSync(root) ? root : null;
  }

  async function sweepThread(threadId: string, apply: boolean): Promise<LogEntry[]> {
    const thread = await bb.sdk.threads.get({ threadId });
    if (apply && thread.archivedAt == null) return [];
    const root = await storageRoot(threadId);
    if (!root) return [];
    const entries = await sweep({ threadId, threadTitle: thread.title ?? null, root, apply });
    if (apply) await appendLog(logFile(), entries);
    return entries;
  }

  function enqueue<T>(job: () => Promise<T>): Promise<T> {
    const next = queue.then(job, job);
    queue = next.catch(() => undefined);
    return next;
  }

  bb.events.on("thread.archived", ({ thread }) => {
    clearTimeout(timers.get(thread.id));
    timers.set(
      thread.id,
      setTimeout(() => {
        timers.delete(thread.id);
        void enqueue(() => sweepThread(thread.id, true))
          .then((entries) => {
            const removed = entries.filter((entry) => entry.action === "removed");
            if (entries.length) bb.log.info(`thread ${thread.id}: removed ${removed.length} of ${entries.length} repository copies`);
          })
          .catch((error: unknown) => bb.log.error(`thread ${thread.id}: cleanup failed: ${String(error)}`));
      }, DELAY_MS),
    );
  });

  bb.events.on("thread.unarchived", ({ thread }) => {
    clearTimeout(timers.get(thread.id));
    timers.delete(thread.id);
  });

  bb.cli.register({
    name: "scratch-cleanup",
    summary: "Check or clean repository copies in a thread's storage",
    commands: [
      { name: "scan", summary: "Show what cleanup would do for a thread, without removing anything", usage: "bb scratch-cleanup scan <thread-id>" },
      { name: "apply", summary: "Clean an archived thread's storage now and log it", usage: "bb scratch-cleanup apply <thread-id>" },
      { name: "log", summary: "Print the cleanup log path and its last entries", usage: "bb scratch-cleanup log [count]" },
    ],
    async run(argv) {
      const [command, arg] = argv;
      if (command === "log") {
        const file = logFile();
        const count = Math.min(Math.max(Number.parseInt(arg ?? "20", 10) || 20, 1), 200);
        const text = existsSync(file) ? await readFile(file, "utf8") : "";
        const lines = text.split("\n").filter(Boolean).slice(-count);
        return { exitCode: 0, stdout: [file, ...lines].join("\n") };
      }
      if ((command === "scan" || command === "apply") && arg) {
        const entries = await enqueue(() => sweepThread(arg, command === "apply"));
        if (command === "apply" && !entries.length) return { exitCode: 0, stdout: "nothing to do (thread not archived or no repository copies)" };
        return { exitCode: 0, stdout: entries.map((entry) => JSON.stringify(entry)).join("\n") || "no repository copies" };
      }
      return { exitCode: 2, stderr: "usage: bb scratch-cleanup scan|apply <thread-id> | log [count]" };
    },
  });

  bb.onDispose(() => {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  });
}
