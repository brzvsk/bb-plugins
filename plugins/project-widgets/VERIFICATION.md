# Verification

## 0.1.0 — 2026-12-05, BB 0.51.0, Plugin SDK 0.6.104

- `tsc --noEmit --noUnusedLocals` and vitest, 9 tests:
  - producer output parsing (whole stdout or last line, errors named by path);
  - store scoping (own plus `*`, no prefix mix-up between `proj_a` and `proj_ab`);
  - producers run only while watched, when due, and for the project in view; a stored `when` still parses;
  - a failed run keeps the last document and its error clears on success;
  - no overlapping runs;
  - `runShell` stdout, exit with stderr, and timeout;
  - ordering and staleness.
- `bb plugin build`; installed from local source; `bb plugin list` shows it running with the `producers` service and `bb widgets`.
- CLI live:
  - `producer`, `push`, `run`, `list`, `remove` paths;
  - `home` resolves to `proj_personal` (needs `projects.list({ includePersonal: true })`);
  - `run` on a push-only widget names that.
- HTTP live: no token 401, bad document 422 with the path, good document 200.
- Watched producer stops: with no card on RUNET open, Connections kept its 14:29:01 update for 36 s; on opening RUNET it was "now" again.
- `smoke.js` 16/16, headless 1700×950 on RUNET:
  - card under the chrome row at the pane's right (top 48, right 16), button 32 px left of bb's right-panel toggle;
  - widgets ordered Connections, Calls, Traffic;
  - no bb section title;
  - Connections kept fresh by the watched producer;
  - Refresh is only on the producer widget;
  - unpin hides the card and stores `false`, pin shows it again;
  - right panel open: card hidden, the button stays as "Show project widgets" and opens a popover, Escape closes it; panel closed: card back;
  - CREATORS without widgets: no card, no button.
- Fixed during the check:
  - bb's `--bb-app-chrome-row-height` is in rem, so it is resolved through a probe element;
  - `RefreshCw` is not a host icon (it fell back to Zap), so the card uses `RotateCw` with a `RotateCcw` fallback.

Not checked:
- the desktop app's window row (button over the traffic-light row);
- the agent tool `project_widget_set` from a real thread (registered; tool sets apply on the next session start);
- the Refresh spinner, which the stub finishes too fast to catch.

## 0.1.1 — 2026-12-05

- Author's report from the desktop app: the button did not click, and the card sat right under the frame's top edge.
- The button lives in the window row, which Electron treats as a drag region. Button and card are now `app-region: no-drag`; they are portaled at the end of `<body>`, so they come after bb's title bar in document order.
- The card sits 12 px under the chrome row.
- `smoke.js` 17/17 headless: new no-drag check, card top 60.
- A real click in the desktop window is still to be confirmed by the author.

## 0.2.0 — 2026-12-05

- Author's direction: each widget is its own plate instead of one card with dividers, and a separator is part of the JSON model.
- The stack is transparent with an 8 px gap; each widget gets the border and background bb's thread context card uses.
- Items of `status`, `list`, `kv` and `metrics` may be `{separator: true, label?}`: a hairline, with an optional heading.
- Union errors still name the item's field: `describeIssues` reads the item branch.
- vitest 10 tests; `smoke.js` 17/17 headless.
- Screenshot on RUNET: three plates; Calls splits "Today" and "Mon" with labelled separators.
- Same day, author: test widgets moved from RUNET to Cockpit (RUNET has none). `smoke.js` now runs on COCKPIT, 17/17.

## First real widget — 2026-12-05

- "Релиз" on CREATORS, written by creators_crm's Release watcher (`scripts/nightly_watch.py`, creators_crm `ac8d6898`):
  - the watcher pushes after every run;
  - a watched producer runs the origin/main copy with `--widget` every 15 min, and on Refresh.
- Live: production `e4824f31614c`, last train deployed with parity OK=88, 1 commit in main beyond production, watcher 05.12 02:00.
- The producer ran from the plugin server, so ssh to production and git work there.
- `smoke.js` now uses RUNET as the project without widgets (CREATORS has one); 17/17.

## Cockpit's widgets — 2026-12-05

- The test stubs on Cockpit are gone. Three widgets come from watched producers running cockpit `scripts/bb_widgets.py` (cockpit `08fe2291`):
  - "Бэкапы": nona-lab failed, litellm and hermes-home off, 7 others folded into one healthy row; snapshot 29.11 with integrity and drill ok;
  - "Джобы": 1 incident open since 03.09; runtime installed; 6 jobs folded;
  - "Звонки": this week's calls with project or "без проекта"; the queue shows 54 of 101 unrouted and 13 failed analyses since 12.09.
- `smoke.js` follows the real widgets, 16/16:
  - titles Бэкапы, Джобы, Звонки;
  - Refresh on Бэкапы returns to "now";
  - all three have Refresh (the push-only check is gone with the stubs).

## 0.3.0 — actions, 2026-12-05

- `action` on items and up to three header `actions`; there is no send field. Schema tests:
  - `send` is rejected;
  - a fourth header action is rejected;
  - the prompt layout: prompt, source line, row text, source error, context.
- Live headless on COCKPIT:
  - 11 rows with actions; the arrow appears only on hover and takes no room otherwise;
  - the folded "в порядке" row is not clickable;
  - clicking nona-lab filled the New thread composer with the prompt, source line, row and command, and focused it;
  - clicking the incident row next kept the first prompt and added the second under it;
  - the composer was cleared after the check.
- A Release document with a rollback, a failed hotfix and a rolled-back train (actions carry the registry line) passed live validation through a temporary widget, removed after.
- `bb widgets run` now says when a run is already going instead of reporting a run that did not happen.
- `smoke.js` 17/17, new check: problem rows are actions, healthy ones are not. The empty project is now BIBLE APP, because RUNET has a "Соединения" widget from another session.
- Producers: cockpit `00dc00c0`, creators_crm `05b5c8d5`.

## 0.3.1 — foldable groups, 2026-12-05

- A status row may carry `items`: it shows folded with a chevron and opens on click (Enter or Space too) to its rows, indented; groups do not nest (test).
- Cockpit's backups and jobs fold their healthy rows into such a group, each row with its time.
- Disabled backups are no longer listed. backup-nona-lab was found disabled at this point, after failing with exit 75.
- Backups refresh at most hourly while watched.
- Live: the Бэкапы group went from 2 rows to 9 and back; no disabled target was shown.
- `smoke.js` 17/17.

## 0.3.2 — producers remember their last run across reloads, 2026-12-05

- Author's report: the hourly Бэкапы widget showed "now" right after opening the Cockpit home.
- Cause: the last-run time lived only in memory. Every plugin reload (several that afternoon) and every manual `bb widgets run` made any producer due on the next view.
- Fix: with nothing in memory, the stored data or error time is the last run (test).
- Live: after a reload, opening COCKPIT left Бэкапы at its previous update ("1 min ago"), no new run.

## 0.3.3 — quiet detail line, 2026-12-05

- A list item's `quietDetail: true` draws its detail line in a fainter grey (muted foreground at 60%).
- Live on Cockpit's Звонки: call rows have quiet details; the failed-queue row keeps its normal detail.

## 0.4.0 — settings page and custom renderers, 2026-12-05

- Settings → Project Widgets, "Widgets by project":
  - each project lists the widgets in its card order: title, kind, source (script with schedule, or push), last update and error;
  - a row opens to its id, producer and refresh commands, and last document as JSON;
  - Custom renderers are listed with size, users and HTML.
  - Live: COCKPIT (Бэкапы, Security watch, Джобы, Звонки), CREATORS (Релиз), RUNET (Соединения · роутер), BIBLE APP (test widget), renderer bars.
- The author's order per project is stored in kv (`order:<project>`) and set with `setOrder`. Ordering UI comes in the next change.
- `custom` widgets: a registered HTML renderer runs in an iframe with `sandbox="allow-scripts"` and a CSP with no network, receives the value by postMessage and reports its height.
  - Live with `examples/bars.html`: three bars; `parent.document` blocked inside the frame; a bar click filled the composer.
- Fixed on the way: the agent tool's schema must not recurse (`z.json()` made the server reload fail); `custom.value` is `z.unknown()`.
- vitest 17; smoke 16/17: the empty-project check failed only because the test widget sat on BIBLE APP at the time.

## 0.5.0 — the card's order is the author's, drag to reorder, SDK 0.6.216, 2026-12-05

- SDK pinned to 0.6.216 (`bb plugin types`); engines bb >=0.51.0. Typecheck clean without changes.
- `order` is gone from widget documents. A card shows the saved project order first, then the rest as added, oldest first (`createdAt` on new entries).
- At load the server moves any old `doc.order` into the project's saved order and strips the field. Live: "moved the order of 6 widget documents"; Cockpit kept Бэкапы, Security watch, Джобы, Звонки.
- Producers updated the same hour: cockpit `7cb10e6c`, creators_crm `40ab3d1f`. The RUNET monitor of another session got the one-line removal in its working tree, not committed by this session.
- `bb widgets order --project <p> --ids a,b,c` puts the given widgets first.
- Drag to reorder, in the card and in Settings: a grip on hover, the dragged item fades, a line marks the drop. ArrowUp/ArrowDown on a focused grip move one step.
- Live headless:
  - dragging Звонки to the top of the Cockpit card showed the line and kept the new order after the server answered;
  - `bb widgets order` restored it;
  - in Settings, ArrowDown and ArrowUp on a grip moved Бэкапы and back.
- vitest 18 (order: saved first, then oldest; the migration).

## 0.6.0 — actions are calls into bb's surfaces, 2026-12-05

- An action is `{label?, confirm?, steps: [{call, args?}]}`. `call` is `sdk.<area>.<method>`, `rpc.<pluginId>.<method>`, `navigate.<method>` or `composer.<method>`, resolved on the live objects (`actions.ts`).
- String args take templates: row, widget, project (id, name, hostId, path of the default checkout), source, value, prev, steps[i].
- The old `{prompt, context}` shape is gone. Producers moved in the same hour: cockpit `8e071415`, creators_crm `f76b9bc7`.
- Fixed on the way: a stored document that no longer fits now drops only the document. Before, the whole entry vanished with its producer: Джобы and Звонки briefly disappeared after the reload.
- Renderers act through `widget.do(action)` and `widget.call(name, args)`; the card replies with the result or the error.
- `bb widgets actions [--grep]` lists, all read live:
  - 281 sdk methods from the server's sdk;
  - 27 published RPC methods from discovery;
  - the navigate and composer methods the app reported.
- Live headless:
  - Cockpit's incident row put the prompt with a filled `{{source}}` into the composer and focused it; hover text "composer.insert → composer.focus";
  - a renderer bar click ran `widget.do` into the composer;
  - `widget.call("sdk.threads.list")` returned the project's thread;
  - a missing method and a disallowed surface came back as errors naming the step;
  - a renderer's `sdk.terminals.create` (`start: {mode: "command"}`, in the project's checkout via `{{project.hostId}}`/`{{project.path}}`) plus `navigate.experimental_openTerminal` opened a bb terminal showing the command's output. A terminal in /tmp is created but not opened on the New thread screen, as bb documents.
- The test widget and renderer were removed after the checks. vitest 22, smoke 17/17.

## 0.7.0 — human settings, catalog, header, 2026-12-05

- Author's notes: the drag icon showed as a bolt (`GripVertical` is not a host icon) and did not fit inside widgets; the settings were too technical; a catalog of views was missing; Refresh should appear on hover left of the time, both optional, with a plain tooltip on how the widget updates.
- Card:
  - no grip; a widget drags by its title after 4 px of movement, so a click is still a click;
  - Refresh is hidden until hover, left of the time;
  - the time's tooltip says when it updated, how often it refreshes itself (the producer's interval, and whether only while on screen) and when it greys out (`staleAfter`), in s, min, h or days.
- Configuration (`bb.settings.define`): `showTime` and `showRefresh`, both on by default.
- Settings, two tabs:
  - Widgets: project chips; each widget drawn as a real plate from its latest data, with its source and staleness in plain words; Details show command and document; reorder by the `DragDropVertical` grip or arrow keys.
  - Catalog: the five built-in kinds on sample documents with their JSON; custom renderers on the `--sample` value given at registration (`bb widgets renderer set … --sample '<json>'`) with their HTML.
- Plate rendering moved to `plate.tsx`, shared by the card, the settings and the catalog.
- `examples/bars.html` fills its bars (the bar span had no display: block). Registered as `bars` with a sample, unused, as the catalog's custom example.
- Live headless:
  - the Cockpit card header holds title, Refresh (opacity 0, 1 on hover) and time, with the tooltip text above;
  - dragging Джобы by its title moved it to the top; a plain click on a title moved nothing; order restored with `bb widgets order`;
  - Settings showed both tabs, three project chips, four Cockpit plates with their sentences, the five built-ins and bars in a frame.
- vitest 23, smoke 17/17.

## 0.8.0 — placement, precise drag, gallery, quieter settings, 2026-12-05

- Placement setting (`project` default, `thread`, `both`). In threads the widgets form their own card right under bb's thread context card, at its width and right edge, 8 px below, and hide when bb's card is hidden.
  - bb gives the thread and project through an invisible context-card section (anchor only, hidden by CSS); the card is portaled.
  - The author first saw a section inside bb's card and asked for a separate card instead.
  - Clicks there act on the thread's surfaces (`useWidgetAct`, shared with the project card).
  - Live on a Cockpit thread: context card 1400–1688 × 60–130, widgets card 1400–1688 from 138; nothing inside bb's card.
- Drag precision: the drop point counts every item, the dragged one too, so the line always sits in a real gap (and accounts for the card's scroll); a drop that would not move the item shows no line. Live: line at 415 for a 412–420 gap, none over the item's own place; the item landed where aimed.
- Settings: tabs "Installed widgets" and "Components gallery". Beside each plate, one line of facts ("Script, every 1 h while on screen · stale after 1 h · Details") instead of sentences; a short "Drag to reorder · Reset order".
- Gallery samples are generic and in English (Services, Upcoming, Production, Traffic, Project notes); bars sample uses regions.
- vitest 23, smoke 17/17. Placement left at `both` on the author's machine after the check.

## 0.8.1 — live drag, 2026-12-05

- Author's ask: drag should carry the widget and move the others with animation.
- The lifted item follows the pointer with a shadow; the items it passes slide aside by its height plus the gap (160 ms); on release it glides into its place, and only then is the order committed. Transitions exist only during the gesture, so nothing jumps when the list re-renders. The drop line is gone.
- Landing place by edges: going up, the item passes a neighbour once its top edge crosses that neighbour's middle; going down, once its bottom edge does. With the old middle-to-middle rule, dragging by the title to the top landed second.
- Live on Cockpit, mid-drag:
  - Джобы lifted with `translateY(-218px)`, Security watch slid down by 174 px, all with transitions while settling;
  - after release: Джобы, Бэкапы, Security watch, Звонки;
  - order restored with `bb widgets order`.
- Placement setting returned to `both` after a check had set it to `project`.
- vitest 23, smoke 17/17.

## 0.8.2 — nothing on a phone's New thread screen, 2026-12-05

- Author's call: on mobile, just hide the button.
- Below 768 px (bb's compact layout) the New thread screen shows neither the widgets button nor the card; the media query follows resizes.
- Live: at 390×844 no button and no card; resized to 1700×950 in the same page, both back.
- Threads on a phone were already untouched: bb shows a banner there, not the context card our thread card hangs under.
- smoke at commit: 16/17. The Cockpit check expected a fixed order and the author had reordered the card. Fixed in the next commit: the check now compares the set of widgets.

## 0.9.0 — ready for the marketplace, 2026-12-05

- Listing:
  - description of 127 characters starting with a verb;
  - keywords: dashboard, widgets, status, monitoring, project-context, scripts, agents;
  - category memory-and-context, also tasks-and-workflows;
  - icon LayoutList; PLUGIN_OVERVIEW.md;
  - three 2× screenshots: card with a filled composer, Installed widgets, Components gallery.
- Screenshots come from a temporary project "Acme" with neutral demo widgets, cropped to the plugin's surfaces. The project and its widgets were deleted after.
- The `{{source}}` block is now English ("— from the X widget (project), data of … —", "source error: …") like the rest of the plugin's own text.
- README: Security section. Producers are not approval-gated: only `bb widgets producer` sets one, which needs shell access anyway; they are shown in Settings instead. This replaces the earlier TODO, which treated approval as a must before publication.
- `bb plugin publish --check`: no errors. The warnings are the missing release tag, uncommitted changes (before this commit) and the repository topic.
- vitest 23.

# 1.0.0, 2026-12-05: 20 more built-in kinds, a grouped gallery

- New kinds in `kinds/<group>.{schema.ts,tsx,css,samples.ts,test.ts}` (numbers: trend, gauge, chart, segmented, heatmap; progress: progress, quota, countdown, steps, calendar; incidents: health, pipeline, findings, board, logs; content: timeline, table, image, checklist, launcher), built from the author-approved mockup. Shared schema pieces in `schema-base.ts`, the sample action helper in `compose.ts`.
- The components gallery shows every kind by group (Status and health, Numbers and trends, Progress and limits, Time and events, Facts and content, Actions, Custom) as a grid of 288 px plates.
- `tsc --noEmit` clean; vitest 85/85. Built and installed; the gallery rendered in a headless bb with 26 plates and no errors, checked visually (launcher icons use bb's own icon names; table and board labels fit).

# 1.1.0, 2026-12-14: badges, per-widget header, fold, bookmarks

- Title badge: `badge` in the document shows a dot (blue by default, or a tone), a count (bb's grey pill, or a tone; 0 shows nothing) or one-line sandboxed HTML (16×96 px). It stays visible folded or not.
- A click on the title folds the widget (kept in localStorage; a drag-end click is ignored). The card runs to `calc(100vh - 5rem)`.
- Header time and Refresh are per widget (`header:<key>`, Settings checkboxes, `bb widgets header`); the global switches are gone. Views without `header` from an older client fall back to both on.
- List rows with a `url` open through `navigate.openUrl` (bb's in-app-browser setting); `favicons: true` shows site icons.
- `tsc --noEmit` clean; vitest 90/90. Checked in a headless bb: badge variants, fold and reload, header switches, card height.
