## What you get

Each project gets a card of live widgets beside its work: the health of services, what is coming up, a few numbers, the state of the project. Scripts and agents keep the widgets current, so you see where things stand without opening a thread. When something is wrong, one click on that row gives it to an agent.

- **25 built-in kinds in six groups**: status and health (services, a project portfolio, a CI run, findings, a kanban), numbers and trends (metrics, sparklines, a gauge, charts, shares, a daily heatmap), progress and limits (progress bars, quotas, steps, countdowns), time and events (lists, a timeline, a calendar, a log tail), facts and content (label and value pairs, tables, markdown, images) and actions (a launcher, a checklist). Rows fold into groups, so the healthy rest takes one line.
- **Custom views**: an agent can register an HTML renderer for anything the built-in kinds do not cover. It runs in a sandboxed frame without network access.
- **Actions on rows**: a click runs steps against BB's own surfaces. A step can put a prompt in the composer, start a thread, run a command in a BB terminal, open a page, call another plugin's RPC, or run a named shell command registered for that widget on the BB server.
- **Two places**: on the project's New thread screen, as a card that pins like the thread context card, and under the thread context card inside each thread. Use either or both.
- **Your order**: drag widgets by their title. New ones land at the end.
- **Honest freshness**: a widget whose source stopped reporting greys out. Hovering its time says how often it refreshes and when it counts as stale.

## How it works

A widget is a JSON document of one kind. Three things can write one:

- a script the plugin runs on a schedule, or only while the card is on screen;
- `bb widgets push`, or an HTTP push with the plugin token;
- an agent, with the `project_widget_set` tool.

The card redraws when a document changes. Each run or push replaces the widget's last data. A failed run keeps the old data and shows the error.

Actions call BB by name, for example `sdk.threads.spawn` or `rpc.<plugin>.<method>`. Their arguments take templates for the row, the widget and the project. `bb widgets actions` lists what can be called right now.

The plugin ships a skill that teaches agents the format, actions, producers and custom views. Ask an agent to "add a widget that shows …" and it can set one up.

Settings → Project Widgets lists each project's widgets as they look, with where their data comes from. A components gallery shows every kind on sample data, by group.

## Requirements and limits

Requires BB 0.51 or later.

- Scripts run on the BB server's machine with your user's permissions. Add only producers you would run yourself.
- Hidden on phone-width windows.
- The card finds its place next to BB's own controls. A future BB layout change can move it until the plugin is updated.
- Experimental SDK surfaces are used, including the thread context card and the RPC watcher.
