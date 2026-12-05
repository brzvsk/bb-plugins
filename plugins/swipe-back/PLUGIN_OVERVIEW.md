## What you get

- **Back and forward by swipe, everywhere.** Swipe two fingers right to go back, left to go forward: through the BB window's history (the same steps as ⌘[ / ⌘]) and in any BB desktop browser tab.
- **A Chrome-style arrow.** A dark circle slides in from the edge as you swipe. It turns solid when the swipe is long enough, and navigation happens when you lift your fingers. Pull back before lifting to cancel.
- **Scrolling stays scrolling.** Vertical scrolling is never treated as a gesture. Carousels, code blocks and other horizontal scrollers keep the swipe while they can still move; at their edge, a fresh swipe navigates.
- **One swipe, one step.** The screen a swipe lands on ignores the rest of that gesture, and a quick next swipe still counts.
- **Two switches.** Turn the window or the browser part off in the plugin's settings. No toolbar button.

## Limits

- Browser tabs: the top-level page only. Cross-origin iframes do not receive the gesture.
- Pages cannot tell when fingers leave the trackpad. If you hold your fingers completely still with the arrow fully out, navigation happens after about 0.6 seconds.
- Built on experimental SDK surfaces, so a future BB release may need a plugin update.

## Privacy

The plugin reads only scroll movement. It does not read page content, send data anywhere, or need an account.
