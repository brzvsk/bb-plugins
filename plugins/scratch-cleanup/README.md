# Scratch Cleanup

Agents copy repositories into a thread's storage for reviews, preflights and scratch builds, and rarely remove them. When a thread is archived, this plugin checks every git clone and worktree in that thread's storage and removes the ones whose work has landed. Everything it keeps is logged with the reason, so a scheduled disk check can bring the leftovers to a person.

## What it removes

Two minutes after `thread.archived` (archiving is reversible for 30 seconds; unarchiving cancels the run), for each folder with a `.git` dir or file in the thread's storage:

- **Kept** if a process has its working directory inside, there are uncommitted or untracked files, a clone has stash entries or nested repositories, or the work has not landed.
- **Landed** means, after `git fetch origin`: `HEAD` is in the default branch, every patch is in it (`git cherry`), or `gh` reports a merged PR whose head is `HEAD` (squash merges).
- **Removed**: a worktree through `git worktree remove` (never `--force`; git refuses dirty ones), a clone by deleting its folder after a last `git status` check.

Git-ignored files (`node_modules`, `.env`, local databases) do not count as changes and are removed with a landed copy.

## Log

`~/.bb/plugins/scratch-cleanup/files/cleanup.jsonl`, one JSON line per copy: `at`, `threadId`, `threadTitle`, `path`, `kind` (`clone` | `worktree`), `sizeKb`, `branch`, `head`, `action` (`removed` | `kept` | `failed`), `reason`.

## Commands

```sh
bb scratch-cleanup scan <thread-id>    # what cleanup would do; removes nothing, not logged
bb scratch-cleanup apply <thread-id>   # clean an archived thread now and log it
bb scratch-cleanup log [count]         # log path and last entries
```

Threads archived before the plugin was installed are not swept automatically.
