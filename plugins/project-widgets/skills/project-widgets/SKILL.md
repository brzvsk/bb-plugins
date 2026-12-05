---
name: project-widgets
description: Put data on a project's widget card (New thread screen) with `bb widgets` or the project_widget_set tool, attach a script that keeps a widget current, or troubleshoot a stale widget.
---
The Project Widgets card sits at the New thread screen's upper right, per project, with a pin button like the thread context card. Each widget is one JSON document:

```json
{"kind": "status", "title": "Connections", "staleAfter": 120, "order": 1,
 "data": {"items": [{"label": "msk-1", "value": "38 ms", "tone": "good"}]}}
```

Kinds and their `data`:
- `status`: `{items: [{label, value?, detail?, tone?}]}`, a coloured dot per row.
- `list`: `{items: [{title, detail?, quietDetail?, time?, tone?, url?}]}`, for events, calls, meetings; `quietDetail: true` greys the detail line for secondary facts such as participants.
- `kv`: `{items: [{label, value}]}`.
- `metrics`: `{items: [{label, value, note?, tone?}]}`, two per row.
- `markdown`: `{text}`, up to 8000 characters.

In `status`, a row with `"items": [rows]` is a folded group that opens on click, for the healthy rest ("7 в порядке" with each target and its time inside); groups do not nest. In `status`, `list`, `kv` and `metrics`, an item may be a separator instead: `{"separator": true, "label"?: "Today"}`, a line with an optional small heading for the group under it.

Actions: any item of `status`, `list`, `kv` and `metrics` may carry `"action": {"prompt", "context"?}`, and a widget may carry up to three header buttons, `"actions": [{"label", "prompt", "context"?}]`. A click fills the project's New thread composer with the prompt. Under it the card adds the widget, the project, the data time, the row's own text and the source error, then `context` (put a command or a file to start from there). Nothing is sent: the author reads the prompt and presses Enter. Put actions on rows that need someone to act (a failure, a backlog), not on healthy ones.

`tone` is neutral, good, warn, bad or info. `staleAfter` (seconds) greys the widget when no new data came in time; set it for anything live. Up to 50 items.

Scope: `--project` takes a project id, `home` (bb's personal project), a unique part of the name, or `*` for every project. Inside a thread it defaults to the thread's project.

```sh
# Push data (replaces the widget's last document); --json-stdin reads one piped line.
bb widgets push --project runet --id connections --json '{"kind":"status","title":"Connections","data":{"items":[]}}'
# Let the plugin run a script: its stdout is the document. `when watched` runs only while the card is on screen.
bb widgets producer --project runet --id connections --command '/path/check.sh' --every 10 --when watched
bb widgets run --project runet --id connections   # run now (the card's Refresh)
bb widgets list [--project runet]
bb widgets remove --project runet --id connections
```

Producers run with /bin/sh on the bb server's machine, 30 s timeout by default, output up to 256 KB. A failed run keeps the last document and shows the error under it (`bb widgets list` prints it too).

Remote machines push over HTTP with the plugin token (`bb plugin token project-widgets`):

```sh
curl -X POST "$BB/api/v1/plugins/project-widgets/http/push" -H "x-bb-plugin-token: $TOKEN" \
  -H 'content-type: application/json' -d '{"project":"proj_…","id":"connections","widget":{…}}'
```

Agents can call `project_widget_set` with `{id, widget}` to write a widget of their thread's project, for example a short markdown state of the project.
