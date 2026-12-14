---
name: project-widgets
description: Put live data on a project's widget card (New thread screen) and wire clicks to anything bb can do. Use to push or schedule a widget, give rows actions (fill the composer, start a thread, run a command in a bb terminal, call a plugin's RPC), write a custom HTML renderer, set a card's order, or troubleshoot a stale or broken widget.
---

# Project Widgets

Each project's New thread screen has a card of widgets at its upper right, pinned or unpinned like the thread context card. The `placement` setting can also, or instead, put them in a card of their own right under a thread's context card (`project`, `thread`, `both`); there `composer.*` steps write into that thread's composer. Widgets show state that scripts and agents keep current, so the author sees it without opening a thread, and a click on a row starts the work.

## Model

- **Widget**: one JSON document per `<project>/<id>`, kept in the plugin's kv. The project is a bb project id, `home` for the personal project, a unique part of a name, or `*` for every project. The id is a lowercase slug.
- **Writers**: anyone writes the whole document.
  - a producer: a shell command the plugin runs on the bb server's machine; its stdout is the document;
  - `bb widgets push`;
  - HTTP `POST /api/v1/plugins/project-widgets/http/push` with `x-bb-plugin-token` (`bb plugin token project-widgets`), body `{project, id, widget}`;
  - the agent tool `project_widget_set`.
- **Order** belongs to the author: new widgets land at the end; the author drags a widget by its title in the card, or by its grip in Settings → Project Widgets. An agent sets it with `bb widgets order --project <p> --ids a,b,c`. Documents carry no order.
- **Badge**: `badge` puts a sign beside the title, kept while the author has the widget folded (a click on the title folds it). Set it from the state the widget shows; leave it out for widgets with nothing to signal (links).
  - `{"dot": true}`: a blue dot; `{"dot": "good" | "warn" | "bad" | "info" | "neutral"}` in that tone. For example the worst tone of the rows, or a dot only when something needs a look.
  - `{"count": 3}`: a grey count pill like bb's own; with `"tone"` it fills with that color. A count of 0 shows nothing.
  - `{"html": "<span>…</span>"}`: your own markup, one line (16 px) high and up to 96 px wide, in the same sandbox as custom renderers (theme variables, no network, no actions).
- **Staleness**: `staleAfter` (seconds) greys a widget whose data is older. Set it for anything live. It is not how often the widget updates; the producer's `--every` is. Hovering the time on the card says both in plain words.
- **Header**: Refresh appears on hover, left of the time. Per widget, the author hides either in Settings → Project Widgets; an agent does it when asked with `bb widgets header --project <p> --id <id> --time off` (`--refresh off`). Hide the time on a widget whose data does not age, such as a list of links.
- **Look**: by default the plugin draws it, not the document. Prefer the built-in kind that fits and write only data: no colors, sizes or markup in titles and values, and `tone` only where a row's state is good, warn or bad; reach for a custom renderer when no kind fits. A direct style instruction from the author overrides these defaults.
- A run that fails keeps the last document and shows the error under it. A stored document that no longer fits the format is dropped; the widget and its producer stay.

## Document

```json
{"kind": "status", "title": "Бэкапы", "staleAfter": 3600,
 "actions": [{"label": "Разобрать", "steps": [...]}],
 "data": {"items": [
   {"label": "nona-lab", "value": "сбой · 30.11", "tone": "bad", "detail": "exit 75", "action": {"steps": [...]}},
   {"separator": true, "label": "Остальные"},
   {"label": "Все 7 в порядке", "tone": "good", "items": [{"label": "cockpit", "value": "29.11 13:07", "tone": "good"}]}
 ]}}
```

Kinds and their `data`, in the groups the components gallery shows them:

**Status and health**
- `status`: `{items: [{label, value?, detail?, tone?, on?, action?, items?}]}`. A row with `items` is a group that opens on click; groups do not nest. `on` draws a switch: see [Switches](#switches).
- `health`: `{items: [{label, state, owner?, due?, note?, action?}]}`. A portfolio: `state` is on-track, at-risk, off-track or done, drawn as a tone dot and a pill; owner, due and note make the second line.
- `pipeline`: `{branch?, commit?, message?, status?, jobs: [{label, status, duration?, detail?, action?}]}`. One CI run: `status` is passed, failed, running, queued or skipped; `duration` is seconds (so far, for a running job) and draws a thin bar against the longest job; the run's status defaults to one derived from its jobs. Put the action on the failed job.
- `findings`: `{items: [{severity, title, location?, count?, note?, action?}], totals?}`. Alerts, errors, vulnerabilities: `severity` is critical, high, medium, low or info; pills count each severity over the rows, or `totals: {critical?, high?, …}` when the rows are only the top of a longer list; `count` shows as "3×", `note` takes its place otherwise ("in 19 d"). Rows keep your order: put the worst first.
- `board`: `{columns: [{label, count, limit?, tone?, action?}], note?, aside?}`. A kanban at a glance, up to 6 columns: one over its WIP `limit` turns warn and, without a `note`, the footer names it; `aside` is the footer's right side ("6 days left").

**Numbers and trends**
- `metrics`: `{items: [{label, value, note?, tone?, action?}]}`, two per row.
- `trend`: `{value, series: [n, …], delta?, tone?, vs?, previous?: [n, …], start?, end?, action?}`. One metric with its direction: `value` and `delta` are text as they should read ("1,284", "▲ 12.4%"), `tone` colours the delta and the sparkline, `previous` draws last period dashed behind it, `start`/`end` label the line's ends.
- `gauge`: `{value, min?, max?, unit?, label?, warn?, bad?, better?, tone?, action?}`. One number on a dial (default 0–100) whose colour comes from the thresholds, marked on the arc; high counts as worse unless `warn > bad` or `better: "high"` (budgets, free space); `tone` overrides.
- `chart`: `{series: [{name, values: [n, …], tone?}], type?, labels?, stacked?, reference?: {value, label?}, unit?}`. A small bar (default), `line` or `area` chart of up to 5 series; `labels` (one per point) feed the tooltips and the axis ends, `stacked` stacks bars, `reference` draws a dashed line such as an average and puts its label in the legend.
- `segmented`: `{items: [{label, value, display?, tone?, action?}], total?}`. Shares of one whole as a stacked bar plus a row per part with its value (`display` if the number should read otherwise) and percent; with `total` above the sum, the rest of the bar stays empty.
- `heatmap`: `{days: {"YYYY-MM-DD": n} | [{date, count}], end?, weeks?, unit?, tone?}`. Activity per day as weeks Monday to Sunday up to `end` (default today), 1–26 weeks (default the data's span, at least 12); the footer shows the total and the current streak, each cell's tooltip its date and count.

**Progress and limits**
- `progress`: `{items: [{label, done, total?, value?, detail?, eta?, tone?, action?}]}`. Long-running jobs as bars: `done` of `total` (100 when absent, shown as a percent, else "41 / 60"); `value` replaces that text ("stalled · 1.2 / 3 GB"); `detail` and `eta` form a small line under the bar. Tone defaults to info, good once complete; set warn for a stall.
- `quota`: `{items: [{label, used, limit, unit?, value?, warnAt?, badAt?, note?, reset?, tone?, action?}]}`. Used of a limit with a mark at `warnAt` percent (80); the tone is good below it, warn from it, bad from `badAt` (90) unless given. A currency `unit` ("$") goes before the number. The line under the bar (percent, `note`, `reset`) shows when there is a note or reset or the mark is passed.
- `steps`: `{items: [{label, status?, note?, action?}]}`. Up to 8 stages left to right; `status` is done, current, blocked or pending (default). The first blocked stage's `note` (else the current one's) shows under them, red or blue.
- `countdown`: `{target, label?, start?, span?, past?, items?: [{label, at, tone?, action?}]}`. Days/hours/min to an ISO date-time (hours/min/sec in the last day), ticking live; `start` adds a bar of how much of the span is gone ("sprint 62% gone"); `items` are other times read relative to now ("in 41 min"). A passed target reads "passed … ago", or "overdue by …" in red with `past: "overdue"`. Times without an offset are the viewer's local time.

**Time and events**
- `list`: `{items: [{title, detail?, quietDetail?, time?, tone?, url?, on?, action?}], favicons?}`. `quietDetail: true` greys the second line. A row with `url` and no `action` is a link: a click opens it the way bb opens any link (`navigate.openUrl`, so the in-app browser setting decides). `favicons: true` puts each site's favicon left of its row, for bookmarks to different sites; leave it off for a list of one site's records.
- `timeline`: `{items: [{title, time?, detail?, tone?, action?}]}`. What happened recently, newest first: a toned dot per event on a vertical line, the detail as a quiet second line; separators split days.
- `calendar`: `{month?, upcoming?, events: [{date, title, time?, tone?, action?}]}`. A Monday-first month grid (`yyyy-mm`, the viewer's current month when absent) with today highlighted and a dot on each event day in its loudest tone; the next `upcoming` (3) events from today are listed under it as rows. `date` is `yyyy-mm-dd`.
- `logs`: `{lines: [{time?, level?, text}]}`. The tail of a log, oldest first, up to 200 lines: `level` is debug, info, warn or error (errors on a red wash); long lines are cut with the full line on hover, and the box stays scrolled to the newest line. An "Explain errors" button is a widget `actions` entry.

**Facts and content**
- `kv`: `{items: [{label, value?, on?, action?}]}`.
- `table`: `{columns: [{label, align?, mono?}], rows: [{cells: [value | {value, tone?}], action?}]}`. A few rows by up to 6 columns under a header row; the first column aligns left and the rest right unless `align` says otherwise, `tone: "neutral"` greys a cell, and a row's action sees the first cell as `{{row.label}}`, the others as `{{row.value}}` ("p95 1.24 s · rps 18") and all as `{{row.cells}}`.
- `markdown`: `{text}`, up to 8000 characters.
- `image`: `{src, alt?, caption?, badge?, url?}`. One screenshot or preview at its own aspect (at most 360 px tall); `src` is an `https:` URL or a `data:image/…` URL (png, jpeg, gif, webp, avif, svg+xml, up to 400 KB), `badge` sits in the corner ("1280 × 800"), `url` opens on click.

**Actions**
- `launcher`: `{items: [{label, icon?, tone?, action}]}`. Up to 12 buttons, three per row, each with a BB icon name ("Cloud", "Beaker", "FileText", "GitBranch"; unknown names show a generic glyph) tinted by `tone`, for the project's usual moves; every button needs an action.
- `checklist`: `{items: [{label, done?, note?, tone?, owner?, action?}]}`. Items to tick under a "4 / 7" count; `note` is a short toned state ("overdue"), `owner` a name. The document is the truth: a click runs the item's action (ask an agent, run a script that ticks it and pushes the widget again) and never toggles the box itself.

- `custom`: `{renderer, value}`: drawn by a registered HTML renderer (below); `value` is any JSON.

- In `status`, `list`, `kv`, `metrics`, `timeline`, `checklist`, `health`, `findings`, `progress` and `quota`, an item may be `{separator: true, label?}`.
- `tone` is neutral, good, warn, bad or info.
- Up to 50 items.
- Put actions on rows that need someone to act, not on healthy ones. Fold the healthy rest into a group, freshest first.

## Actions

An action is a list of calls into bb's public surfaces, by name. The plugin has no action types of its own: a step names a method on one of four live objects, and the plugin calls it.

| call | object | covers |
| --- | --- | --- |
| `sdk.<area>.<method>` | `useSdk()` | threads (spawn, send, pin, archive…), projects, terminals, environments, hosts, files, plugins, system |
| `rpc.<pluginId>.<method>` | `sdk.plugins.callRpc` | any plugin's published RPC: git, pull requests, push notifications… |
| `navigate.<method>` | `useBbNavigate()` | toThread, toProject, toCompose, openUrl, experimental_toSettings, experimental_openTerminal… |
| `composer.<method>` | the New thread composer | insert, replace, focus, submit; `fillThreadDraft(threadId, text)` opens another thread and adds the text under its draft, without sending |

```json
{"label": "optional hover text or header button text", "confirm": "optional question before running",
 "steps": [{"call": "sdk.threads.spawn", "args": {...}}, {"call": "navigate.toThread", "args": ["{{prev.id}}"]}]}
```

Steps:
- `args` is one object, an array (spread as arguments) or absent.
- Steps run in order. Each sees the earlier results as `prev` and `steps[i]`. The first failure stops the action and shows under the widget, naming the step.

Templates in string args:
- `{{row.label}}`, `{{row.value}}`, `{{row.text}}`;
- `{{widget.title}}`, `{{widget.id}}`;
- `{{project.id}}`, `{{project.name}}`, `{{project.hostId}}`, `{{project.path}}` (its default checkout);
- `{{source}}`: a block naming the widget, project, data time, row and source error;
- `{{value}}` (a custom widget's value), `{{prev.…}}`, `{{steps[0].…}}`.

A string that is only `{{path}}` keeps the value's type.

List what can be called right now: `bb widgets actions [--grep text]`. Use `bb plugin rpc inspect <plugin> <method>` for an RPC's input.

Common shapes:

```json
// Add a prompt to the composer under any draft, focused; the author presses Enter.
{"steps": [{"call": "composer.insert", "args": ["Разберись, почему падает {{row.label}}\n\n{{source}}", {"at": "end", "block": true}]}, {"call": "composer.focus"}]}

// Start a thread now and open it.
{"steps": [{"call": "sdk.threads.spawn", "args": {"projectId": "{{project.id}}", "environment": {"type": "project-default"}, "prompt": "Почини {{row.label}}\n\n{{source}}"}},
           {"call": "navigate.toThread", "args": ["{{prev.id}}"]}]}

// Run a command in a bb terminal and show it (the terminal must be in the project's checkout to open on the New thread screen).
{"steps": [{"call": "sdk.terminals.create", "args": {"scope": {"kind": "host_path", "hostId": "{{project.hostId}}", "cwd": "{{project.path}}"}, "start": {"mode": "command", "command": "cockpit jobs run backup-nona-lab"}, "cols": 120, "rows": 30, "title": "backup"}},
           {"call": "navigate.experimental_openTerminal", "args": [{"terminalId": "{{steps[0].id}}"}]}]}

// Open an existing thread with a prompt under its draft; the author reads and sends it.
{"steps": [{"call": "composer.fillThreadDraft", "args": ["thr_…", "Проверь {{row.label}}\n\n{{source}}"]}]}

// Write to an existing thread.
{"steps": [{"call": "sdk.threads.send", "args": {"threadId": "thr_…", "mode": "queue-if-active", "input": [{"type": "text", "text": "Проверь {{row.label}}", "mentions": []}]}}]}
```

A click is the author's decision; actions are not limited. Make what a click does visible: give `label` a plain description when the steps are not obvious, and `confirm` anything destructive. `confirm` asks in place under the widget (Confirm / Cancel); declining runs nothing.

### Switches

`on: true|false` on a `status`, `list` or `kv` row draws a switch in that state. The widget never owns the state: the document reports it, and a click runs the row's `action`. After the action, the card reruns the widget's producer, so the switch shows the state the action left. On a failed or declined action it goes back.

So the producer reads the real state and writes both `on` and the action that changes it. A bb automation, for example (`bb automation show <id> --json` gives `enabled`):

```json
// Producer output while the automation runs; when it is paused, write on: false and automations_resume.
{"label": "Auto-moderation", "on": true, "action": {"label": "Pause auto-moderation",
  "steps": [{"call": "rpc.automations.automations_pause", "args": {"projectId": "{{project.id}}", "automationId": "auto_…"}}]}}
```

Use a switch only on a widget with a producer: a pushed widget does not rerun, and its switch shows the old state until the next push. Give the switch a handle that already exists (an automation, a plugin RPC, a script); do not invent a setting for the widget to keep.

## Producers

```sh
bb widgets producer --project cockpit --id backups --command 'python3 /path/widgets.py backups' \
  --every 3600 --timeout 90 [--refreshCommand '…']
bb widgets run --project cockpit --id backups      # now; says so when a run is already going
bb widgets list [--project p]                      # source, last update, error
bb widgets remove --project p --id x
```

Producer options:
- a producer runs every `--every` seconds only while a card that shows it is on screen;
- work that must happen whether or not anyone looks is a bb automation (`bb automation create`) that pushes its result with `bb widgets push`; the producer only keeps the screen fresh;
- Refresh on the card runs `--refreshCommand`, or `--command` without it.

How producers run:
- with /bin/sh on the bb server's machine, with the server's PATH (set your own if needed);
- output up to 256 KB;
- the last run time survives reloads.

Keep producers read-only and fast, and print one document. Write the actions they need into the document; do not make the producer do the work.

## Custom renderers

```sh
bb widgets renderer set hosts-map --html "$(cat hosts-map.html)" --description "Hosts on a map" \
  --sample '{"hosts": [{"name": "msk-1", "x": 0.4, "y": 0.3}]}'   # what data.value looks like; shown in the gallery
bb widgets renderer list | remove <name>
```

How a renderer runs:
- It is an HTML body fragment: markup, `<style>`, `<script>`.
- It runs in an iframe with `sandbox="allow-scripts"`. There is no same-origin access to bb and no network: CSP `default-src 'none'`, with inline script and style allowed.
- Theme variables are set: `--foreground`, `--muted-foreground`, `--border`, `--popover`, `--state-hover`, `--good`, `--warn`, `--bad`, `--info`.
- The frame takes the height of its content, up to 600 px.
- Unless the author asked for another look, match the plates around it: 12 px text with 1.4 line height, the theme variables above for colors, rows about 22 px high with `--state-hover` behind a clickable one, no background, border or shadow of its own. The Components gallery shows the reference.

API inside the frame:
- `widget.onUpdate(fn)`: called with `{value, title, updatedAt}` now and on every new document.
- `widget.value`, `widget.title`, `widget.updatedAt`.
- `widget.do(action)`: runs an action (same shape as above) and resolves with the last step's result or rejects with the error.
- `widget.call(name, args)`: one step, for example `widget.call("sdk.threads.list", {projectId})` to read data.

Treat a renderer as code with the author's permissions: it can call anything an action can. Keep calls to what the widget shows.

## Settings page

Settings → Project Widgets has two tabs:
- **Installed widgets**: one project at a time. Each widget is drawn as on its card from the latest data, with where its data comes from and how often it updates in plain words. Details show the producer command and the last document. The author reorders by the grip, or with ArrowUp and ArrowDown on it.
- **Components gallery**: the built-in kinds on sample data with their JSON, and every custom renderer on its `--sample` value with its HTML. Give every renderer a sample, or the gallery shows it empty.

## Troubleshooting

- **"stale" (greyed):** the producer stopped. Check `bb widgets list` for the error, `bb plugin logs project-widgets`, and whether the card was on screen: producers run only then.
- **"the stored document no longer fits":** the format changed. Rerun the producer or push again.
- **An action error under a widget:** the message names the step. Check the call with `bb widgets actions --grep` and its arguments with the SDK types or `bb plugin rpc inspect`.
- **No card on a project:** it has no widgets, or the pane is narrow. A narrow pane, such as one with the right panel open, shows the card as a popover from the header button.
