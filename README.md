# BB plugins

Independent [BB](https://getbb.app) plugins in one repository, each in `plugins/<name>` with its own package manifest, lockfile, version and README. There is no root workspace and no shared runtime dependency.

## Install

Plugins marked **Marketplace** install from BB's plugin store (Settings → Installed plugins, or `bb plugin search <name>`). Any plugin installs from a checkout:

```sh
bb plugin install . --plugin <name>
```

`.bb/plugins.json` is the installation index for that command, not a marketplace submission.

## Plugins

| Plugin | Folder | What it does | Status |
| --- | --- | --- | --- |
| Tab Close Right | `tab-close-right` | Keeps tab icons on the left and close buttons on the right. | Marketplace |
| Browser Gestures | `browser-gestures` | Two-finger trackpad swipes go back and forward in the BB desktop browser, with a Chrome-style arrow. | Marketplace |
| Auto-hide Panel | `auto-hide-panel` | Hides the right panel when its last content tab closes. | Marketplace |
| Sessions’ switcher | `sessions-switcher` | Alt+Tab-style switching between recent sessions: hold, cycle, release. | Marketplace |
| Archived Threads Toggle | `archived-toggle` | One sidebar footer button shows or hides archived threads. | Marketplace |
| Play Continue | `play-continue` | Double Escape stops a run; a Play button continues a stopped or failed turn. | Marketplace |
| Hide Models | `model-visibility` | Moves chosen model IDs from the main picker into More models, per provider. | Marketplace |
| Project Widgets | `project-widgets` | A card of live project widgets (status, lists, metrics, notes, custom views) that scripts and agents keep current; a click on a row hands it to an agent. | Ready for the marketplace, first release pending |
| Burn | `burn` | What each thread costs, per prompt and across threads, with budgets. Fork of [kalindudc/burn](https://github.com/kalindudc/burn) by Kalindu De Costa with OpenCode usage, DeepSeek peak-hour pricing and token counts; see its [credits](plugins/burn/README.md#credits). | Local |
| Project Home | `new-thread-layout` | The New thread screen as a project's home, and a sidebar of project tiles with the schedule. | Local |
| Swipe Back | `swipe-back` | Two-finger swipes go back and forward in the window's history. | Local |
| Side Slash | `side-slash` | `/side` in a thread's composer opens bb's Side chat. | Local |
| Background Output | `background-output` | A running background command in the thread banner opens its output file. | Local |
| Context Card Extras | `context-card-extras` | The thread's branch and its automations in the thread context card. | Local |
| Child Thread Model | `child-thread-model` | Active child threads show the model and reasoning level of their last turn. | Local |
| Handoff Child | `handoff-child` | In handoff mode the new thread becomes a child of its source. | Local |
| Pinned Project Line | `pinned-project-line` | Pinned threads show their project under the title. | Local |
| Plan Tab | `plan-tab` | An Open link next to the plan path in Plan review (stopgap for get-bb/bb#4379). | Local |
| Browser No Drag | `browser-no-drag` | Keeps pages such as Linear clickable in the BB desktop browser (workaround for get-bb/bb#5862). | Local |
| Table Expand | `table-expand` | Opens a markdown table from the timeline full width in a dialog. | Local |
| Panel New Tab | `panel-new-tab` | An empty right panel opens on a new tab instead of Info. | Local |
| Sidebar Focus | `sidebar-focus` | A focus button on sidebar group headers, with In progress, Scheduled and Done lines. Superseded by Project Home. | Local, disabled |

**Local** plugins are used from this checkout and not listed in the marketplace.

## Releases

Each plugin is released on its own, with immutable tags named `<folder>/vX.Y.Z`, for example `tab-close-right/v0.1.0`. The plugins already in the marketplace are listed through BB Community catalog entries. Each entry points at this repository with `subdir: "plugins/<folder>"`, `tagPrefix: "<folder>/"` and a version range. Adding a folder does not list a plugin.
