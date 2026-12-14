import { spawn } from "node:child_process";
import { projectTag } from "./contract";
import { shellKey, entriesFor, writeDoc, writeError, type Kv } from "./store";
import { parseProducerOutput, type Entry, type Producer } from "./widget";

/** Only the CLI registers commands. Widget data and RPC callers supply a name, never shell text. */
export async function runNamed(kv: Kv, project: string, id: string, name: string, run: RunCommand = runShell) {
  const commands = await kv.get<Record<string, string>>(shellKey(project, id));
  if (!commands || !Object.prototype.hasOwnProperty.call(commands, name)) throw new Error("Unknown widget command");
  const result = await run(commands[name]!, 30);
  if (!result.ok) throw new Error(result.error);
  return { ok: true };
}

const OUTPUT_LIMIT = 256 * 1024;

export type CommandResult = { ok: true; stdout: string } | { ok: false; error: string };
export type RunCommand = (command: string, timeoutSec: number) => Promise<CommandResult>;

/** Runs a producer command through /bin/sh on the bb server's machine, with a timeout and a cap on its output. */
export const runShell: RunCommand = (command, timeoutSec) =>
  new Promise(resolve => {
    const child = spawn("/bin/sh", ["-c", command], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const done = (result: CommandResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      done({ ok: false, error: `timed out after ${timeoutSec}s` });
    }, timeoutSec * 1000);
    child.stdout.on("data", chunk => {
      stdout += chunk;
      if (stdout.length > OUTPUT_LIMIT) {
        child.kill("SIGKILL");
        done({ ok: false, error: "output over 256 KB" });
      }
    });
    child.stderr.on("data", chunk => void (stderr = (stderr + chunk).slice(-2000)));
    child.on("error", error => done({ ok: false, error: error.message }));
    child.on("close", code =>
      done(code === 0 ? { ok: true, stdout } : { ok: false, error: `exit ${code}${stderr.trim() ? `: ${stderr.trim().split("\n").at(-1)}` : ""}` }),
    );
  });

const keyOf = (e: Pick<Entry, "project" | "id">) => `${e.project}:${e.id}`;

/**
 * Runs producers and remembers when each last ran. One run per widget at a time; a write invalidates
 * the card reads of the widget's scope so every open card redraws.
 */
export class Producers {
  private readonly running = new Set<string>();
  private readonly lastRun = new Map<string, number>();

  constructor(
    private readonly kv: Kv,
    private readonly invalidate: (tags: string[]) => void,
    private readonly runCommand: RunCommand = runShell,
    private readonly now: () => number = Date.now,
  ) {}

  isRunning(entry: Pick<Entry, "project" | "id">): boolean {
    return this.running.has(keyOf(entry));
  }

  /**
   * Runs one widget's producer now. Returns the error, or null on success. Runs are bounded by their
   * timeout rather than a caller's signal, so a card closing mid-run still records the result.
   */
  async run(entry: Entry & { producer: Producer }): Promise<string | null> {
    const key = keyOf(entry);
    if (this.running.has(key)) return null;
    this.running.add(key);
    this.lastRun.set(key, this.now());
    this.invalidate([projectTag(entry.project)]);
    try {
      const result = await this.runCommand(entry.producer.command, entry.producer.timeout);
      const parsed = result.ok ? parseProducerOutput(result.stdout) : result;
      if (parsed.ok) await writeDoc(this.kv, entry.project, entry.id, parsed.doc, this.now());
      else await writeError(this.kv, entry.project, entry.id, parsed.error, this.now());
      return parsed.ok ? null : parsed.error;
    } finally {
      this.running.delete(key);
      this.invalidate([projectTag(entry.project)]);
    }
  }

  private due(entry: Entry): entry is Entry & { producer: Producer } {
    if (!entry.producer) return false;
    // After a plugin reload the memory is empty: the stored data or error time stands in for the last
    // run, so opening the card does not rerun an hourly producer that ran ten minutes ago.
    const stored = Math.max(entry.updatedAt ?? 0, entry.errorAt ?? 0) || undefined;
    const last = this.lastRun.get(keyOf(entry)) ?? stored;
    return last === undefined || this.now() - last >= entry.producer.every * 1000;
  }

  /** One tick while a project's card is on screen: its producers whose interval has passed. */
  async tickWatched(projectId: string): Promise<void> {
    const entries = await entriesFor(this.kv, projectId);
    await Promise.all(entries.filter(e => this.due(e)).map(e => this.run(e)));
  }
}

export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise(resolve => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(timer), resolve()), { once: true });
  });
}
