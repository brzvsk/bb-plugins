# Project Widgets

A card of widgets at the New thread screen's upper right, per project: connection status, upcoming calls, key values, metrics, a short state of the project. It behaves like bb's thread context card:
- it sits beside the content when the pane is wide enough (pane width − 312 px ≥ 760 px);
- it moves the centered column aside while the pane is under 1384 px;
- a button left of bb's right-panel toggle pins or unpins it, and the choice stays (localStorage `project-widgets.pinned`, on by default);
- in a narrow pane (the right panel open, a small window) the card hides and the button opens the widgets as a popover; Escape or a click outside closes it.

A project without widgets shows neither card nor button. Local only; not published to the marketplace.

## Model

The plugin knows no data sources. A widget is one JSON document in one of five kinds:
- `status`: rows with a coloured dot;
- `list`: events, calls, meetings, with time, detail and link;
- `kv`: labels and values;
- `metrics`: big numbers, two per row;
- `markdown`: free text.

In the first four kinds an item may also be a separator (`{"separator": true, "label"?: …}`): a line, with an optional heading for the group under it. Each widget is its own plate in the stack.

The card draws documents by kind, so a new source is a new script, not a plugin change. The schema is in `widget.ts`; agents get it from the `project-widgets` skill.

The plugin keeps the last document per widget in its kv storage. Every write invalidates the card reads of that project (RPC tag `widgets:<project>`), so open cards redraw. There are two ways in.

**Pull.** `bb widgets producer` attaches a shell command whose stdout is the document. The plugin runs it with `/bin/sh` on the bb server's machine, with a timeout (30 s by default) and output up to 256 KB:
- `--when always`: on a timer, whether or not anyone is looking;
- `--when watched`: only while that project's card is on screen (`rpc.experimental_whileWatched`), which is the realtime mode;
- the card's Refresh (or `bb widgets run`): now.

A failed run keeps the last document and shows the error under it.

**Push.** Any of these writes a document:
- `bb widgets push`;
- HTTP `POST /api/v1/plugins/project-widgets/http/push` with the plugin token (`bb plugin token project-widgets`), for other machines and long-running daemons;
- the agent tool `project_widget_set`, which writes to the thread's project.

Widgets with `staleAfter` grey out when their data is older than that many seconds, so a dead source does not keep showing a green status.

## Test widgets

The skeleton's data is fake on purpose and lives on Cockpit only:

```sh
bb widgets producer --project cockpit --id connections --every 5 --when watched \
  --command "$PWD/examples/connections-stub.sh"
bb widgets push --project cockpit --id calls --json '{"kind":"list","title":"Calls (stub)","order":2,"data":{"items":[{"separator":true,"label":"Today"},{"title":"Созвон с провайдером","time":"14:00"}]}}'
bb widgets push --project cockpit --id traffic --json '{"kind":"metrics","title":"Traffic (stub)","order":3,"data":{"items":[{"label":"users online","value":"1 284","tone":"good"}]}}'
bb widgets push --project cockpit --id state --json '{"kind":"markdown","title":"State of the project","order":0,"data":{"text":"…"}}'
```

## Checks

```sh
npm run typecheck && npx vitest run && bb plugin build .
S=$(bb browser-automation open --backend local --headless --machine <host> --json | jq -r .id)
bb browser-automation run "$S" --timeout 120s --script "$(cat smoke.js)"
```

Requires Project Home's sidebar tiles for the smoke check's navigation. The card itself only needs bb's `homepageSection` slot; it reads the project from the composer's selection.

## TODO

- **Approve producers before they run.** Any agent with the CLI can attach an arbitrary shell command that then runs on a timer. That is acceptable on the author's own machine, but approval must come first before any publication. bb Dashboards does this: a script source runs only after the user has read and approved it. A likely shape: `bb widgets producer` stores the command as pending, and the card shows it with Approve and Reject until the author decides; changing the command makes it pending again.
