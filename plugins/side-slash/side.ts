/**
 * `/side <text>` in a thread's composer opens bb's Side chat with that text instead of sending it
 * to the thread. bb has no plugin slash commands (get-bb/bb#4807 asks for this one) and lets no
 * plugin open another plugin's tab, so this drives bb's own UI: the side panel's New tab menu and
 * its "Start side chat" row, then the side chat's composer. Selectors below are bb's markup.
 */
export const THREAD_COMPOSER = "#thread-detail-follow-up-composer";
const PANEL = '[data-panel-id="thread-detail-secondary-panel"]';
const PANEL_TOGGLE = 'button[aria-keyshortcuts="Meta+J"]';
const NEW_TAB = "[data-panel-new-tab]";
const NEW_TAB_ITEM = "button[data-panel-new-tab-item]";
const START_SIDE_CHAT = "Start side chat";
const SUBMIT = "button[data-promptbox-submit-action]";

/** The text after `/side`, or null when the draft is not a `/side` command. */
export function sideCommand(draft: string): string | null {
  const match = /^\s*\/side(?:\s+([\s\S]*))?$/.exec(draft);
  if (!match) return null;
  return (match[1] ?? "").trim();
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function waitFor<T>(find: () => T | null | undefined, timeoutMs = 4000): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() > end) return null;
    await wait(50);
  }
}

/** Replace an editor's whole content through the browser's editing commands, which ProseMirror honours. */
export function replaceText(doc: Document, editor: HTMLElement, text: string): void {
  editor.focus();
  const selection = doc.getSelection();
  const range = doc.createRange();
  range.selectNodeContents(editor);
  selection?.removeAllRanges();
  selection?.addRange(range);
  if (text) doc.execCommand("insertText", false, text);
  else doc.execCommand("delete", false);
}

const visible = (el: Element) => el.getClientRects().length > 0;

/** Open bb's Side chat for the thread in view; with text, put it in the side chat's composer and send it. */
export async function openSideChat(doc: Document, text: string, options: { submit?: boolean } = {}): Promise<boolean> {
  if (![...doc.querySelectorAll(NEW_TAB)].some(visible)) {
    doc.querySelector<HTMLButtonElement>(PANEL_TOGGLE)?.click();
  }
  const newTab = await waitFor(() => [...doc.querySelectorAll<HTMLElement>(NEW_TAB)].find(visible));
  if (!newTab) return false;
  const panel = doc.querySelector(PANEL);
  const editorsBefore = new Set(panel ? panel.querySelectorAll('[contenteditable="true"]') : []);
  newTab.click();
  const start = await waitFor(() =>
    [...doc.querySelectorAll<HTMLButtonElement>(NEW_TAB_ITEM)].find(b => b.textContent?.trim() === START_SIDE_CHAT && visible(b)),
  );
  if (!start) return false;
  start.click();
  // The side chat's own composer: a new editor in the side panel.
  const editor = await waitFor(
    () => [...(doc.querySelector(PANEL)?.querySelectorAll<HTMLElement>('[contenteditable="true"]') ?? [])].find(e => !editorsBefore.has(e) && visible(e)),
    15000,
  );
  if (!editor) return false;
  editor.focus();
  if (!text) return true;
  replaceText(doc, editor, text);
  // The side chat composer's own Submit button (the nearest one around its editor).
  let box: Element | null = editor;
  while (box && !box.querySelector(SUBMIT)) box = box.parentElement;
  const submit = await waitFor(() => {
    const button = box?.querySelector<HTMLButtonElement>(SUBMIT);
    return button && !button.disabled ? button : null;
  }, 2000);
  if (!submit) return false;
  if (options.submit === false) return true;
  submit.click();
  return true;
}
