/**
 * bb's own Back and Forward: the "Go back" / "Go forward" buttons in the window's top bar,
 * bound to ⌘[ and ⌘] by default (commands `history.back` / `history.forward`). The swipe
 * presses those buttons, so it steps through exactly the history the shortcuts do and follows
 * a rebound shortcut. Without the button, it sends the default shortcut itself.
 */
import type { Direction } from "./swipe";

const BUTTON: Record<Direction, string> = {
  back: 'button[aria-label="Go back"]',
  forward: 'button[aria-label="Go forward"]',
};
const KEY: Record<Direction, { key: string; code: string }> = {
  back: { key: "[", code: "BracketLeft" },
  forward: { key: "]", code: "BracketRight" },
};

/** bb marks an unavailable step with `aria-disabled`, not always with `disabled`. */
const isOff = (button: HTMLButtonElement) => button.disabled || button.getAttribute("aria-disabled") === "true";

export function canGo(doc: Document, direction: Direction): boolean {
  const button = doc.querySelector<HTMLButtonElement>(BUTTON[direction]);
  return button ? !isOff(button) : true;
}

export function go(doc: Document, direction: Direction): void {
  const button = doc.querySelector<HTMLButtonElement>(BUTTON[direction]);
  if (button) {
    if (!isOff(button)) button.click();
    return;
  }
  doc.dispatchEvent(new KeyboardEvent("keydown", { ...KEY[direction], metaKey: true, bubbles: true, cancelable: true }));
}
