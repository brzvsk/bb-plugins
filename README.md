# BB plugins

Independent [BB](https://getbb.app) plugins in one repository, each in `plugins/<name>` with its own package manifest, lockfile, version and README. There is no root workspace and no shared runtime dependency.

## Install

Plugins marked **Marketplace** install from BB's plugin store (Settings → Installed plugins, or `bb plugin search <name>`). Any plugin installs from a checkout:

```sh
bb plugin install . --plugin <name>
```

`.bb/plugins.json` is the installation index for that command, not a marketplace submission.

## Plugins

### Navigation

| Plugin | What it does | Marketplace | Preview |
| --- | --- | --- | --- |
| [Swipe Back](plugins/swipe-back) | Two-finger trackpad swipes go back and forward, in the BB window's history and in the BB desktop browser, with a Chrome-style arrow. Replaces Browser Gestures. | Prepared, first release pending (replaces [Browser Gestures](https://getbb.app/marketplace/browser-gestures)) | <img src="plugins/swipe-back/screenshots/swipe-in-progress.jpg" width="200"> |
| [Sessions’ switcher](plugins/sessions-switcher) | Alt+Tab-style switching between recent sessions: hold, cycle, release. | [Marketplace](https://getbb.app/marketplace/sessions-switcher) | <img src="plugins/sessions-switcher/screenshots/demo.webp" width="200"> |

### Panels and tabs

| Plugin | What it does | Marketplace | Preview |
| --- | --- | --- | --- |
| [Tab Close Right](plugins/tab-close-right) | Keeps tab icons on the left and close buttons on the right. | [Marketplace](https://getbb.app/marketplace/tab-close-right) | <img src="plugins/tab-close-right/screenshots/close-button-right.jpg" width="200"> |
| [Auto-hide Panel](plugins/auto-hide-panel) | Hides the right panel when its last content tab closes. | [Marketplace](https://getbb.app/marketplace/auto-hide-panel) | <img src="plugins/auto-hide-panel/screenshots/demo.webp" width="200"> |
| [Panel New Tab](plugins/panel-new-tab) | An empty right panel opens on a new tab instead of Info. | Local |  |
| [Browser No Drag](plugins/browser-no-drag) | Keeps pages such as Linear clickable in the BB desktop browser (workaround for get-bb/bb#5862). | Local |  |

### Projects and sidebar

| Plugin | What it does | Marketplace | Preview |
| --- | --- | --- | --- |
| [Project Widgets](plugins/project-widgets) | A card of live project widgets (status, lists, metrics, notes, custom views) that scripts and agents keep current; a click on a row hands it to an agent. | Prepared, first release pending | <img src="plugins/project-widgets/screenshots/card.png" width="200"> |
| [Project Home](plugins/new-thread-layout) | The New thread screen as a project's home, and a sidebar of project tiles with the schedule. | Local |  |
| [Archived Threads Toggle](plugins/archived-toggle) | One sidebar footer button shows or hides archived threads. | [Marketplace](https://getbb.app/marketplace/archived-toggle) | <img src="plugins/archived-toggle/screenshots/archived-shown.png" width="200"> |

### Threads and composer

| Plugin | What it does | Marketplace | Preview |
| --- | --- | --- | --- |
| [Play Continue](plugins/play-continue) | Double Escape stops a run; a Play button continues a stopped or failed turn. | [Marketplace](https://getbb.app/marketplace/play-continue) | <img src="plugins/play-continue/screenshots/play.png" width="200"> |
| [Side Slash](plugins/side-slash) | `/side` in a thread's composer opens bb's Side chat. | Prepared, first release pending |  |
| [Handoff Child](plugins/handoff-child) | In handoff mode the new thread becomes a child of its source. | Local |  |
| [Context Card Extras](plugins/context-card-extras) | The thread's branch and its automations in the thread context card. | Local |  |
| [Scratch Cleanup](plugins/scratch-cleanup) | When a thread is archived, removes its landed repository copies from thread storage and logs the rest. | Local |  |
| [Child Thread Model](plugins/child-thread-model) | Active child threads show the model and reasoning level of their last turn. | Local |  |
| [Background Output](plugins/background-output) | A running background command in the thread banner opens its output file. | Local |  |
| [Plan Tab](plugins/plan-tab) | An Open link next to the plan path in Plan review (stopgap for get-bb/bb#4379). | Local |  |
| [Table Expand](plugins/table-expand) | Opens a markdown table from the timeline full width in a dialog. | Local |  |

### Models and cost

| Plugin | What it does | Marketplace | Preview |
| --- | --- | --- | --- |
| [Hide Models](plugins/model-visibility) | Moves chosen model IDs from the main picker into More models, per provider. | [Marketplace](https://getbb.app/marketplace/model-visibility) | <img src="plugins/model-visibility/screenshots/more-models-home.jpg" width="200"> |
| [Burn](plugins/burn) | What each thread costs, per prompt and across threads, with budgets. Fork of [kalindudc/burn](https://github.com/kalindudc/burn) by Kalindu De Costa with OpenCode usage, DeepSeek peak-hour pricing and token counts; see its [credits](plugins/burn/README.md#credits). | Local | <img src="plugins/burn/assets/screenshots/bb-chip-card.png" width="200"> |

**Local** plugins are used from this checkout and not listed in the marketplace.

## Releases

Each plugin is released on its own, with immutable tags named `<folder>/vX.Y.Z`, for example `tab-close-right/v0.1.0`. The marketplace lists a plugin from its newest tag, and only when its folder is in `.bb/plugins.json`; the listing (description, category, tags, screenshots, overview) comes from that tagged commit's `package.json` and `PLUGIN_OVERVIEW.md`. A folder without a tag is not listed.

Self-publishing needs the repository topic `bb-plugin`. Until it is set, the plugins above are listed through older BB Community catalog entries that point at this repository.

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).
