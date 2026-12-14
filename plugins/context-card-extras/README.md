# Context Card Extras

Adds two things to BB's **thread context card** (Settings → Experiments → Thread context card):

- **Notify parent** (child threads only): the Info tab's choice of which outcomes wake the parent thread (Every outcome, Only when stuck, Off), changed in place.
- **Branch**: the thread's current branch, with how far it is ahead of or behind its merge base (e.g. `4 ahead of main`). Detached checkouts show the short commit.

Data comes from BB's bundled Git plugin (`bb--git` `status`) and the thread itself; nothing is stored. A thread's automations live in Project Home's sidebar schedule (new-thread-layout). Rows appear only in panes whose thread context kind is `card`; the Info tab is unchanged.

Requires BB 0.48.1 or later. Uses experimental SDK slots (`experimental_threadContextCardRow`), so a future BB may need an update.
