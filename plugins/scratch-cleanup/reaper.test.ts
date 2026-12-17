import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { decide, sweep, type TreeFacts } from "./reaper";

const clean: TreeFacts = { branch: "main", head: "abc", dirty: 0, stashes: 0, nestedRepos: 0, linkedWorktrees: 0, busy: false, landed: "commits are in origin/main", problem: null };

describe("decide", () => {
  it("removes a clean, idle copy whose work landed", () => {
    expect(decide(clean)).toEqual({ action: "remove", reason: "commits are in origin/main" });
  });

  it.each([
    [{ busy: true }, "a running process works inside it"],
    [{ dirty: 2 }, "2 uncommitted or untracked file(s)"],
    [{ stashes: 1 }, "1 stash entry"],
    [{ nestedRepos: 1 }, "1 nested repository inside"],
    [{ linkedWorktrees: 1 }, "1 linked worktree(s) still depend on it"],
    [{ landed: null }, "work has not landed: no merged PR and commits not in the default branch"],
    [{ problem: "fetch from origin failed, landing unknown", landed: null }, "fetch from origin failed, landing unknown"],
  ])("keeps %o", (patch, reason) => {
    expect(decide({ ...clean, ...patch })).toEqual({ action: "keep", reason });
  });
});

function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", ...args], { cwd, encoding: "utf8" });
}

describe("sweep", () => {
  it("removes landed copies and keeps everything that could hold work", async () => {
    const base = mkdtempSync(join(tmpdir(), "scratch-cleanup-"));
    const origin = join(base, "origin.git");
    git(base, "init", "--bare", origin);
    const main = join(base, "main");
    git(base, "clone", origin, main);
    writeFileSync(join(main, "a.txt"), "a");
    git(main, "add", ".");
    git(main, "commit", "-m", "first");
    git(main, "push", "-q", "origin", "main");

    const storage = join(base, "thread-storage");
    const landed = join(storage, "review", "landed");
    const dirty = join(storage, "review", "dirty");
    const ahead = join(storage, "preflight", "ahead");
    const worktree = join(storage, "wt");
    for (const path of [landed, dirty, ahead]) git(base, "clone", "-q", origin, path);
    writeFileSync(join(dirty, "notes.md"), "unsaved");
    writeFileSync(join(ahead, "b.txt"), "b");
    git(ahead, "add", ".");
    git(ahead, "commit", "-m", "local only");
    git(main, "worktree", "add", "-q", "--detach", worktree);

    const dry = await sweep({ threadId: "thr_test", threadTitle: "t", root: storage, apply: false });
    expect(dry.map((entry) => [entry.path, entry.action]).sort()).toEqual(
      [
        [ahead, "kept"],
        [dirty, "kept"],
        [landed, "would-remove"],
        [worktree, "would-remove"],
      ].sort(),
    );
    expect(existsSync(landed)).toBe(true);

    const applied = await sweep({ threadId: "thr_test", threadTitle: "t", root: storage, apply: true });
    expect(applied.filter((entry) => entry.action === "removed").map((entry) => entry.path).sort()).toEqual([landed, worktree].sort());
    expect(existsSync(landed)).toBe(false);
    expect(existsSync(worktree)).toBe(false);
    expect(existsSync(dirty)).toBe(true);
    expect(existsSync(ahead)).toBe(true);
    expect(git(main, "worktree", "list")).not.toContain(worktree);
  }, 60_000);

  it("removes worktrees before the clone they hang off, and keeps a clone whose worktree holds work", async () => {
    const base = mkdtempSync(join(tmpdir(), "scratch-cleanup-"));
    const origin = join(base, "origin.git");
    git(base, "init", "--bare", origin);
    const seed = join(base, "seed");
    git(base, "clone", "-q", origin, seed);
    writeFileSync(join(seed, "a.txt"), "a");
    git(seed, "add", ".");
    git(seed, "commit", "-m", "first");
    git(seed, "push", "-q", "origin", "main");

    const storage = join(base, "thread-storage");
    const repo = join(storage, "a-repo");
    const cleanWt = join(storage, "z-clean");
    git(base, "clone", "-q", origin, repo);
    git(repo, "worktree", "add", "-q", "--detach", cleanWt);
    const applied = await sweep({ threadId: "thr_test", threadTitle: "t", root: storage, apply: true });
    expect(applied.map((entry) => [entry.path, entry.action])).toEqual([
      [cleanWt, "removed"],
      [repo, "removed"],
    ]);

    const repo2 = join(storage, "b-repo");
    const dirtyWt = join(storage, "y-dirty");
    git(base, "clone", "-q", origin, repo2);
    git(repo2, "worktree", "add", "-q", "--detach", dirtyWt);
    writeFileSync(join(dirtyWt, "notes.md"), "unsaved");
    const second = await sweep({ threadId: "thr_test", threadTitle: "t", root: storage, apply: true });
    expect(second.map((entry) => [entry.path, entry.action, entry.reason])).toEqual([
      [dirtyWt, "kept", "1 uncommitted or untracked file(s)"],
      [repo2, "kept", "1 linked worktree(s) still depend on it"],
    ]);
    expect(git(dirtyWt, "status", "--porcelain")).toContain("notes.md");
  }, 60_000);
});
