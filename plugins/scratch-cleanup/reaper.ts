import { execFile } from "node:child_process";
import { appendFile, lstat, readdir, rm } from "node:fs/promises";
import { dirname, join, sep } from "node:path";

export type TreeKind = "clone" | "worktree";

export interface Tree {
  path: string;
  kind: TreeKind;
}

export interface TreeFacts {
  branch: string | null;
  head: string | null;
  dirty: number;
  stashes: number;
  nestedRepos: number;
  linkedWorktrees: number;
  busy: boolean;
  landed: string | null;
  problem: string | null;
}

export type Verdict = { action: "remove"; reason: string } | { action: "keep"; reason: string };

export interface RunResult {
  code: number;
  stdout: string;
}

export type Run = (cmd: string, args: string[], cwd: string, timeoutMs?: number) => Promise<RunResult>;

const PATH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin", process.env.PATH ?? ""].join(":");

export const run: Run = (cmd, args, cwd, timeoutMs = 60_000) =>
  new Promise((resolve) => {
    execFile(
      cmd,
      args,
      { cwd, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, PATH, GIT_TERMINAL_PROMPT: "0" } },
      (error, stdout) => {
        const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
        resolve({ code, stdout: String(stdout ?? "") });
      },
    );
  });

const SKIP = new Set(["node_modules", ".git", ".next", "dist", "build", "target", ".venv"]);

/** Every git tree under root (a folder with a `.git` dir or file), without descending into one. */
export async function findTrees(root: string, maxDepth = 5): Promise<Tree[]> {
  const trees: Tree[] = [];
  async function walk(dir: string, depth: number): Promise<void> {
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    const git = entries.find((entry) => entry.name === ".git");
    if (git && dir !== root) {
      trees.push({ path: dir, kind: git.isDirectory() ? "clone" : "worktree" });
      return;
    }
    if (depth >= maxDepth) return;
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.isSymbolicLink() || SKIP.has(entry.name)) continue;
      await walk(join(dir, entry.name), depth + 1);
    }
  }
  await walk(root, 0);
  return trees;
}

/** The decision itself: remove only landed, clean, idle copies with nothing else inside. */
export function decide(facts: TreeFacts): Verdict {
  if (facts.problem) return { action: "keep", reason: facts.problem };
  if (facts.busy) return { action: "keep", reason: "a running process works inside it" };
  if (facts.dirty > 0) return { action: "keep", reason: `${facts.dirty} uncommitted or untracked file(s)` };
  if (facts.stashes > 0) return { action: "keep", reason: `${facts.stashes} stash entr${facts.stashes === 1 ? "y" : "ies"}` };
  if (facts.nestedRepos > 0) return { action: "keep", reason: `${facts.nestedRepos} nested repositor${facts.nestedRepos === 1 ? "y" : "ies"} inside` };
  if (facts.linkedWorktrees > 0) return { action: "keep", reason: `${facts.linkedWorktrees} linked worktree(s) still depend on it` };
  if (!facts.landed) return { action: "keep", reason: "work has not landed: no merged PR and commits not in the default branch" };
  return { action: "remove", reason: facts.landed };
}

/** Processes whose working directory is inside one of the paths. */
export async function busyPaths(paths: string[], exec: Run = run): Promise<Set<string>> {
  const busy = new Set<string>();
  if (!paths.length) return busy;
  const result = await exec("lsof", ["-a", "-d", "cwd", "-F", "n"], "/", 30_000);
  const cwds = result.stdout
    .split("\n")
    .filter((line) => line.startsWith("n"))
    .map((line) => line.slice(1));
  for (const path of paths) {
    if (cwds.some((cwd) => cwd === path || cwd.startsWith(path + sep))) busy.add(path);
  }
  return busy;
}

async function defaultRef(path: string, exec: Run): Promise<string | null> {
  const symbolic = await exec("git", ["symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"], path);
  if (symbolic.code === 0 && symbolic.stdout.trim()) return symbolic.stdout.trim();
  for (const ref of ["origin/main", "origin/master"]) {
    if ((await exec("git", ["rev-parse", "--verify", "-q", ref], path)).code === 0) return ref;
  }
  return null;
}

async function landedHow(path: string, branch: string | null, head: string, exec: Run): Promise<string | null> {
  const ref = await defaultRef(path, exec);
  if (ref) {
    if ((await exec("git", ["merge-base", "--is-ancestor", "HEAD", ref], path)).code === 0) return `commits are in ${ref}`;
    const cherry = await exec("git", ["cherry", ref, "HEAD"], path);
    if (cherry.code === 0 && !cherry.stdout.split("\n").some((line) => line.startsWith("+"))) return `every patch is in ${ref}`;
  }
  if (branch) {
    const prs = await exec("gh", ["pr", "list", "--head", branch, "--state", "merged", "--json", "number,headRefOid", "--limit", "5"], path, 30_000);
    if (prs.code === 0) {
      try {
        const merged = (JSON.parse(prs.stdout) as { number: number; headRefOid: string }[]).find((pr) => pr.headRefOid === head);
        if (merged) return `PR #${merged.number} merged`;
      } catch {
        // gh printed something other than JSON: treat as not landed
      }
    }
  }
  return null;
}

export async function inspect(tree: Tree, busy: boolean, exec: Run = run): Promise<TreeFacts> {
  const facts: TreeFacts = { branch: null, head: null, dirty: 0, stashes: 0, nestedRepos: 0, linkedWorktrees: 0, busy, landed: null, problem: null };
  const head = await exec("git", ["rev-parse", "HEAD"], tree.path);
  if (head.code !== 0) return { ...facts, problem: "not a readable git repository" };
  facts.head = head.stdout.trim();
  const branch = await exec("git", ["symbolic-ref", "-q", "--short", "HEAD"], tree.path);
  facts.branch = branch.code === 0 ? branch.stdout.trim() || null : null;
  const status = await exec("git", ["status", "--porcelain", "--ignore-submodules=none"], tree.path);
  if (status.code !== 0) return { ...facts, problem: "git status failed" };
  facts.dirty = status.stdout.split("\n").filter(Boolean).length;
  if (tree.kind === "clone") {
    const stash = await exec("git", ["stash", "list"], tree.path);
    facts.stashes = stash.stdout.split("\n").filter(Boolean).length;
    facts.nestedRepos = (await findTrees(tree.path, 4)).length;
    const list = await exec("git", ["worktree", "list", "--porcelain"], tree.path);
    const blocks = list.stdout.split("\n\n").filter((block) => block.startsWith("worktree "));
    facts.linkedWorktrees = blocks.slice(1).filter((block) => !/^prunable/m.test(block)).length;
  }
  if (busy || facts.dirty || facts.stashes || facts.nestedRepos || facts.linkedWorktrees) return facts;
  const fetch = await exec("git", ["fetch", "--prune", "--quiet", "origin"], tree.path, 120_000);
  facts.landed = await landedHow(tree.path, facts.branch, facts.head, exec);
  if (!facts.landed && fetch.code !== 0) facts.problem = "fetch from origin failed, landing unknown";
  return facts;
}

export async function sizeKb(path: string, exec: Run = run): Promise<number | null> {
  const result = await exec("du", ["-sk", path], "/", 120_000);
  const kb = Number.parseInt(result.stdout.split("\t")[0] ?? "", 10);
  return Number.isFinite(kb) ? kb : null;
}

/** Remove one tree: a worktree through its main repository (git refuses dirty ones), a clone by deleting its folder. */
export async function remove(tree: Tree, exec: Run = run): Promise<string | null> {
  if (tree.kind === "worktree") {
    const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], tree.path);
    if (common.code !== 0) return "cannot find the worktree's repository";
    const result = await exec("git", ["worktree", "remove", tree.path], dirname(common.stdout.trim()));
    return result.code === 0 ? null : "git worktree remove refused";
  }
  const status = await exec("git", ["status", "--porcelain"], tree.path);
  if (status.code !== 0 || status.stdout.trim()) return "changed while being checked";
  const info = await lstat(tree.path);
  if (!info.isDirectory()) return "not a directory";
  await rm(tree.path, { recursive: true, force: true });
  return null;
}

export interface LogEntry {
  at: string;
  threadId: string;
  threadTitle: string | null;
  path: string;
  kind: TreeKind;
  sizeKb: number | null;
  branch: string | null;
  head: string | null;
  action: "removed" | "kept" | "failed" | "would-remove";
  reason: string;
}

export async function appendLog(file: string, entries: LogEntry[]): Promise<void> {
  if (!entries.length) return;
  await appendFile(file, entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n", "utf8");
}

export interface SweepOptions {
  threadId: string;
  threadTitle: string | null;
  root: string;
  apply: boolean;
  exec?: Run;
}

/** Check every copy in one thread's storage; remove the landed ones when apply is set. */
export async function sweep({ threadId, threadTitle, root, apply, exec = run }: SweepOptions): Promise<LogEntry[]> {
  // Worktrees first: their main clone may sit in the same storage and must outlive them.
  const trees = (await findTrees(root)).sort((a, b) => Number(a.kind === "clone") - Number(b.kind === "clone"));
  const busy = await busyPaths(trees.map((tree) => tree.path), exec);
  const entries: LogEntry[] = [];
  for (const tree of trees) {
    const facts = await inspect(tree, busy.has(tree.path), exec);
    const verdict = decide(facts);
    const size = await sizeKb(tree.path, exec);
    const base = { at: new Date().toISOString(), threadId, threadTitle, path: tree.path, kind: tree.kind, sizeKb: size, branch: facts.branch, head: facts.head };
    if (verdict.action === "keep") {
      entries.push({ ...base, action: "kept", reason: verdict.reason });
    } else if (!apply) {
      entries.push({ ...base, action: "would-remove", reason: verdict.reason });
    } else {
      const failure = await remove(tree, exec).catch((error: unknown) => String(error));
      entries.push({ ...base, action: failure ? "failed" : "removed", reason: failure ? `${verdict.reason}; ${failure}` : verdict.reason });
    }
  }
  return entries;
}
