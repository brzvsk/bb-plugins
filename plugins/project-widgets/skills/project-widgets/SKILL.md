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
- **Staleness**: `staleAfter` (seconds) greys a widget whose data is older. Set it for anything live. It is not how often the widget updates; the producer's `--every` is. Hovering the time on the card says both in plain words.
- **Header**: Refresh appears on hover, left of the time. The author can hide the time or the button in the plugin's configuration (`showTime`, `showRefresh`).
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

Kinds and their `data`:
- `status`: `{items: [{label, value?, detail?, tone?, action?, items?}]}`. A row with `items` is a group that opens on click; groups do not nest.
- `list`: `{items: [{title, detail?, quietDetail?, time?, tone?, url?, action?}]}`. `quietDetail: true` greys the second line.
- `kv`: `{items: [{label, value, action?}]}`.
- `metrics`: `{items: [{label, value, note?, tone?, action?}]}`, two per row.
- `markdown`: `{text}`, up to 8000 characters.
- `custom`: `{renderer, value}`: drawn by a registered HTML renderer (below); `value` is any JSON.

Rules:
- In `status`, `list`, `kv` and `metrics`, an item may be `{separator: true, label?}`.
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
| `composer.<method>` | the New thread composer | insert, replace, focus, submit |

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

// Write to an existing thread.
{"steps": [{"call": "sdk.threads.send", "args": {"threadId": "thr_…", "mode": "queue-if-active", "input": [{"type": "text", "text": "Проверь {{row.label}}", "mentions": []}]}}]}
```

A click is the author's decision; actions are not limited. Make what a click does visible: give `label` a plain description when the steps are not obvious, and `confirm` anything destructive.

## Producers

```sh
bb widgets producer --project cockpit --id backups --command 'python3 /path/widgets.py backups' \
  --every 3600 --when watched --timeout 90 [--refreshCommand '…']
bb widgets run --project cockpit --id backups      # now; says so when a run is already going
bb widgets list [--project p]                      # source, last update, error
bb widgets remove --project p --id x
```

Producer options:
- `--when always` runs on a timer;
- `--when watched` runs only while that project's card is on screen;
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

- **"stale" (greyed):** the producer stopped. Check `bb widgets list` for the error, `bb plugin logs project-widgets`, and whether the card was on screen for a `watched` producer.
- **"the stored document no longer fits":** the format changed. Rerun the producer or push again.
- **An action error under a widget:** the message names the step. Check the call with `bb widgets actions --grep` and its arguments with the SDK types or `bb plugin rpc inspect`.
- **No card on a project:** it has no widgets, or the pane is narrow. A narrow pane, such as one with the right panel open, shows the card as a popover from the header button.
