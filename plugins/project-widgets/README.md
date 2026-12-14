# Project Widgets

A card of widgets at the New thread screen's upper right, per project: connection status, upcoming calls, key values, metrics, a short state of the project. It behaves like bb's thread context card:
- it sits beside the content when the pane is wide enough (pane width − 312 px ≥ 760 px);
- it moves the centered column aside while the pane is under 1384 px;
- a button left of bb's right-panel toggle pins or unpins it, and the choice stays (localStorage `project-widgets.pinned`, on by default);
- in a narrow pane (the right panel open, a small window) the card hides and the button opens the widgets as a popover; Escape or a click outside closes it.

<img src="screenshots/card.png" alt="The widget card on a project's New thread screen; a click on the failing row put a prompt in the composer" width="760">

<table><tr>
<td width="50%"><img src="screenshots/installed-widgets.png" alt="Settings: a project's widgets and where their data comes from"></td>
<td width="50%"><img src="screenshots/components-gallery.png" alt="Settings: the components gallery, by group"></td>
</tr></table>

A project without widgets shows neither card nor button. The `placement` setting can also put the widgets in a card of their own under each thread's context card. Hidden on phone-width windows. Install it from the BB marketplace, or from a checkout with `bb plugin install . --plugin project-widgets`.

## Model

The plugin knows no data sources. A widget is one JSON document of one of 25 built-in kinds, or `custom`:
- status and health: `status` (rows with a coloured dot; a row with `items` folds into a group), `health`, `pipeline`, `findings`, `board`;
- numbers and trends: `metrics`, `trend`, `gauge`, `chart`, `segmented`, `heatmap`;
- progress and limits: `progress`, `quota`, `steps`, `countdown`;
- time and events: `list`, `timeline`, `calendar`, `logs`;
- facts and content: `kv`, `table`, `markdown`, `image`;
- actions: `launcher`, `checklist`;
- `custom`: drawn by an HTML renderer an agent registered.

Kinds made of rows also take separators (`{"separator": true, "label"?: …}`). Each widget is its own plate in the stack. Each kind is in `kinds/<group>.*` (schema, renderer, styles, gallery sample); the full format is in the `project-widgets` skill.

**Order** is the author's. New widgets land at the end; the author drags a widget by its title in the card or by its grip in Settings, and agents use `bb widgets order`. Documents carry no order. The saved order lives in kv per project. A document's `badge` (a dot, a count or a bit of sandboxed HTML) sits beside the title and stays when the widget is folded. A click on a widget's title folds it to its header; that is this client's view (localStorage), not widget state, so a push never unfolds it.

**Actions** are calls into bb by name, with no action types of the plugin's own (`actions.ts`). A row's `action` or a header button runs steps such as `{"call": "sdk.threads.spawn", "args": {...}}`. Four surfaces are available:
- `sdk.<area>.<method>`: `useSdk()`;
- `rpc.<pluginId>.<method>`: any plugin's published RPC through `sdk.plugins.callRpc`;
- `navigate.<method>`: `useBbNavigate()`;
- `composer.<method>`: the New thread composer; `composer.fillThreadDraft(threadId, text)` opens another thread and adds the text under its draft through bb's own `insert` (an app overlay holds the composer of the thread in view), never sending.

How steps run:
- They run in order; each sees the earlier results.
- String arguments take templates: `{{row.label}}`, `{{project.path}}`, `{{source}}` (where the click came from), `{{prev.id}}`.
- A new bb method is usable as soon as bb has it.
- `bb widgets actions` lists what can be called now: the live sdk, the plugins' discovered RPC, and the navigate and composer methods the app reported.
- A failure names the step under the widget.
- A click is the author's decision, so actions are not limited. The hover text shows what a click does, and `confirm` asks first, in place under the widget.
- A row with `on` draws a switch. The state stays the document's: a click runs the row's action, then the producer reruns and reports the new state.

**Custom renderers** are HTML fragments registered with `bb widgets renderer set`:
- they run in an iframe with scripts only, with no same-origin access and no network by CSP;
- they get the widget's value by postMessage and size themselves;
- they act through `widget.do(action)` and `widget.call(name, args)`, which use the same runner.

**Settings** (Settings → Project Widgets) have two tabs:
- Installed widgets: one project at a time, each widget drawn from its latest data with how it updates in plain words, and its command and document behind Details;
- Components gallery: the built-in kinds on generic sample data, and the custom renderers on their `--sample` value.

`placement` chooses where widgets show: the project's New thread screen (default), a card of their own right under each thread's context card, or both. What a widget's header shows is set per widget in Settings (or `bb widgets header`): the time (its tooltip says how the widget updates and when it greys out) and the Refresh button, which appears on hover left of the time. Both are on until the author hides them; the choice is kept in kv by widget key and goes away with the widget.

The plugin keeps the last document per widget in its kv storage. Every write invalidates the card reads of that project (RPC tag `widgets:<project>`), so open cards redraw. A stored document that no longer fits the format is dropped; the widget, its producer and its place stay. There are two ways in.

**Pull.** `bb widgets producer` attaches a shell command whose stdout is the document. The plugin runs it with `/bin/sh` on the bb server's machine, with a timeout (30 s by default) and output up to 256 KB:
- every `--every` seconds while a card that shows it is on screen (`rpc.experimental_whileWatched`);
- on the card's Refresh (or `bb widgets run`): now, with `--refreshCommand` when set;
- after a row switch's action, so the switch shows the new state.

Background work that must run unwatched belongs in a bb automation that pushes its result; the plugin has no timer of its own. Producers stored with the old `--when` keep working and run only while watched.

A failed run keeps the last document and shows the error under it.

**Push.** Any of these writes a document:
- `bb widgets push`;
- HTTP `POST /api/v1/plugins/project-widgets/http/push` with the plugin token (`bb plugin token project-widgets`), for other machines and long-running daemons;
- the agent tool `project_widget_set`, which writes to the thread's project.

Widgets with `staleAfter` grey out when their data is older than that many seconds, so a dead source does not keep showing a green status.

## Examples

- `examples/connections-stub.sh` is a stand-in producer for trying the card on a project without real data.
- `examples/bars.html` is a custom renderer (horizontal bars) with a click action; register it with `bb widgets renderer set bars --html "$(cat examples/bars.html)" --sample '<json>'`.

## Checks

```sh
npm run typecheck && npx vitest run && bb plugin build .
S=$(bb browser-automation open --backend local --headless --machine <host> --json | jq -r .id)
bb browser-automation run "$S" --timeout 120s --script "$(cat smoke.js)"
```

Requires Project Home's sidebar tiles for the smoke check's navigation. The card itself only needs bb's `homepageSection` slot; it reads the project from the composer's selection.

## Security

- **Producers** are shell commands the plugin runs on the BB server's machine with the user's permissions. Only `bb widgets producer` sets one, so anything able to set a producer can already run shell commands. Pushes over HTTP and the agent tool write documents only. Producers are therefore not gated by an approval step: it would add no protection. They are made visible instead: Settings → Project Widgets shows every producer's command.
- **Actions** run only on a click, with the user's BB session. They are unlimited on purpose: the click is the user's decision. Hovering a row shows the calls it makes, and `confirm` asks first.
- **Custom renderers** run in an iframe with `sandbox="allow-scripts"` and a CSP that allows no network. They reach BB only through `widget.do` and `widget.call`, which use the same action runner.

### Named shell actions

On a trusted BB server, pass `--shells '{"show":"open -a Calculator"}'` to
`bb widgets push` and use `{"steps":[{"call":"shell.run","args":["show"]}]}`
on a row or labelled header button. Names are scoped to the widget. The CLI
option replaces the command map, omission preserves it, and `{}` clears it.
Removing the widget clears its commands. Commands run under /bin/sh on the BB
server with a 30-second timeout. No template substitution or arguments from the
document enter the shell. Anyone who can invoke the RPC can trigger registered
actions, so only register commands safe for that audience. Never embed secrets.
