# Swipe Back

Two-finger trackpad swipes go back and forward, like Chrome on macOS, in two places:

- **The BB window.** A swipe steps through the window's history: the same steps as ⌘[ / ⌘] and BB's own Go back / Go forward buttons, which the swipe presses, so a rebound shortcut keeps working. Without those buttons it sends ⌘[ / ⌘].
- **The BB desktop browser.** A swipe goes back or forward in the open browser tab.

<table><tr>
<td width="50%"><img src="screenshots/swipe-in-progress.jpg" alt="A swipe in progress: the arrow slides in from the edge"></td>
<td width="50%"><img src="screenshots/swipe-ready.jpg" alt="The arrow turns solid when the swipe is long enough"></td>
</tr></table>

How a swipe behaves:

- Swipe right to go back, left to go forward.
- A dark arrow slides in from the edge as you swipe. Navigation happens when you lift your fingers with the arrow fully out; pull back to cancel.
- Horizontal scrollers (wide code blocks, tables, carousels) keep the swipe while they can still scroll in that direction. At their edge, a new swipe navigates.
- Vertical scrolling, swipes with modifier keys and swipes with no history in that direction are ignored.
- One swipe moves one step: the screen it lands on ignores the same gesture's momentum.

Nothing is added to the toolbar. Turn either place off in Settings → Installed plugins → Swipe Back, or the whole plugin with `bb plugin disable swipe-back`.

## Limits

- Browser tabs: top-level documents only. Cross-origin iframes do not receive the gesture.
- A page cannot see when fingers leave the trackpad. A finger held completely still at the end commits after about 0.6 seconds; a slow release without momentum commits after the same delay.
- Uses experimental Plugin SDK surfaces (the browser page API and the app overlay), so a future BB release may require an update.

No page content is read or sent anywhere. No external services or accounts.

## Development

Requires BB 0.51+ and Plugin SDK 0.6.216.

```sh
npm ci
npm run typecheck
npm test
npm run build
```

`gesture.test.mjs` replays recorded MacBook trackpad sessions from `fixtures/trackpad-trace.json` against the browser-tab script and needs Node 22.18+ for TypeScript stripping. `swipe.test.ts` and `back.test.ts` cover the window swipe in jsdom with Vitest.

Formerly two plugins: Browser Gestures (browser tabs, marketplace id `browser-gestures`, last 0.1.1) and Swipe Back (the window). 0.2.0 merged them as Browser Gestures; 0.3.0 renamed the result Swipe Back, with the id `swipe-back`.
