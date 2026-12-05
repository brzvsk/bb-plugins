/**
 * bb's own Back: the "Go back" button in the window's top bar, bound to ⌘[ by
 * default (command `history.back`, "Go back in this window's history"). The
 * swipe presses that button, so it steps through exactly the history ⌘[ does
 * and follows a rebound shortcut. Without the button, it sends ⌘[ itself.
 */
const BUTTON = 'button[aria-label="Go back"]';

export function canGoBack(doc: Document): boolean {
  const button = doc.querySelector<HTMLButtonElement>(BUTTON);
  return button ? !button.disabled : true;
}

export function goBack(doc: Document): void {
  const button = doc.querySelector<HTMLButtonElement>(BUTTON);
  if (button) {
    if (!button.disabled) button.click();
    return;
  }
  doc.dispatchEvent(
    new KeyboardEvent("keydown", { key: "[", code: "BracketLeft", metaKey: true, bubbles: true, cancelable: true }),
  );
}
