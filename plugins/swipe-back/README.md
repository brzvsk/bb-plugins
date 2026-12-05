# Swipe Back

Two-finger trackpad swipes move through the bb window's history: right goes
back, left goes forward. They are the same steps as ⌘[ / ⌘] and bb's own
**Go back** / **Go forward** buttons, which the swipe presses (so rebound
shortcuts keep working). Without those buttons it sends ⌘[ / ⌘].

A dark arrow slides in from the edge the swipe comes from (left for back,
right for forward), like Chrome's swipe; lifting with the arrow fully out
navigates, pulling back cancels. A finger held completely still commits after
about 0.6 s, since a page cannot see fingers lift. Horizontal scrollers (wide
code blocks, tables) keep the swipe until they reach their edge on that side;
vertical scrolls and modifier keys are ignored, and nothing happens when there
is nowhere to go that way.

The native Browser pane is a separate page; its swipes belong to Browser
Gestures. One swipe moves one step: the screen it lands on ignores the same
gesture's momentum.
