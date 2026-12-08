---
name: sessions-switcher
description: Configure the Sessions’ switcher shortcut or explain recent-session switching in BB.
---
Hold Command and tap backtick (Control on non-Mac platforms), then release to open the selected session. Arrow keys move the selection; Escape cancels. The command palette opens the switcher for mouse/Enter selection. Seven sessions are shown; visited sessions precede recently updated fallback candidates. Visit history is local to this browser profile; archived/hidden/deleted threads are excluded. Provider icons follow the sidebar’s Organize → Rows → Provider icons setting. While it is open BB hides a visible native Browser tab (BB 0.51+ browser-dimming count), as for its own dialogs.

Change the shortcut in Settings → Keyboard → Switch recent sessions, or:

```sh
bb settings keyboard set plugin:sessions-switcher/cycle 'Mod+J'
bb settings keyboard reset plugin:sessions-switcher/cycle
```

BB resolves shortcut conflicts. A modifier-free binding stays open until Enter/click. Terminal or embedded-browser focus may reserve keys for its own surface. Disable/reload removes the switcher and pending navigation.

Choose **Horizontal cards** (default) or **Vertical list** in **Settings → Installed plugins → Sessions’ switcher → Layout**. The setting applies immediately and preserves the current selection.

If a Browser tab still covers the switcher, BB is older than 0.51 or its dimming protocol changed (get-bb/bb#3812).
