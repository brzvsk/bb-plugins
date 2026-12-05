# Swipe Back

A two-finger trackpad swipe right goes back in the bb window's history: the same
step as ⌘[ and bb's own **Go back** button, which the swipe presses (so a rebound
shortcut keeps working). Without that button it sends ⌘[.

A dark arrow slides in from the left edge of the main area, like Chrome's back
swipe; lifting with the arrow fully out goes back, pulling back cancels. A finger
held completely still commits after about 0.6 s, since a page cannot see fingers
lift. Horizontal scrollers (wide code blocks, tables) keep the swipe until they
reach their left edge; vertical scrolls, swipes left and modifier keys are
ignored, and nothing happens when there is nowhere to go back to.

The native Browser pane is a separate page; its swipes belong to Browser
Gestures. One swipe goes back one step: the screen it lands on ignores the same
gesture's momentum.
