/**
 * bb's background banner: each running command or agent is a row whose aria-label is
 * "Background command: <description>" (agents: "Background agent: <description> · Model <m>").
 * With one task the banner's toggle itself carries that label; with several, the toggle reads
 * "Background commands" and the rows sit in its expanded body.
 */
export const ROW = '[aria-label^="Background command: "], [aria-label^="Background agent: "]';

/** The task description a banner row stands for, or null for anything else. */
export function descriptionOf(label: string | null): string | null {
  if (!label) return null;
  const command = /^Background command: ([\s\S]+)$/.exec(label);
  if (command) return command[1]!;
  const agent = /^Background agent: ([\s\S]+?)(?: · Model [^·]+)?$/.exec(label);
  return agent ? agent[1]! : null;
}

export const BRIDGE_ATTR = "data-background-output-thread";

/** The thread owning an element: the nearest ancestor whose pane markers all name one thread. */
export function threadFor(element: Element): string | null {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const ids = new Set([...node.querySelectorAll<HTMLElement>(`[${BRIDGE_ATTR}]`)].map(b => b.getAttribute(BRIDGE_ATTR)));
    if (ids.size === 1) return [...ids][0]!;
    if (ids.size > 1) return null;
  }
  return null;
}

export const NAME_ATTR = "data-background-output-name";

/** Marks the element in each row that shows the task's description, the one part to underline. */
export function markNames(root: ParentNode): void {
  for (const row of root.querySelectorAll(ROW)) {
    if (row.querySelector(`[${NAME_ATTR}]`)) continue;
    const description = descriptionOf(row.getAttribute("aria-label"));
    if (!description) continue;
    const name = [...row.querySelectorAll("*")].reverse().find(el => el.textContent?.trim() === description);
    name?.setAttribute(NAME_ATTR, "");
  }
}

/** The banner row a click landed on; null for its Stop button or anything outside a row. */
export function rowFor(target: EventTarget | null): Element | null {
  if (!(target instanceof Element)) return null;
  const button = target.closest("button");
  if (button && button.textContent?.trim() === "Stop") return null;
  return target.closest(ROW);
}

/** Claude Code's reply to a background Bash names the file its output streams into. */
export function outputPathIn(text: string | null | undefined): string | null {
  const match = /Output is being written to: (\/\S+?\.output)\b/.exec(text ?? "");
  return match ? match[1]! : null;
}

interface ItemEvent {
  seq: number | string;
  type: string;
  data?: { item?: Record<string, unknown> | null } | null;
}

/**
 * Where a background task's output lives, from its thread's events: the `outputFile` bb records
 * when the task ends, or, while it still runs, the path in the reply of the call that started it.
 * The latest task with this description wins.
 */
export function findOutputFile(events: readonly ItemEvent[], description: string): string | null {
  const items = events.map(e => e.data?.item).filter((i): i is Record<string, unknown> => !!i && typeof i === "object");
  const tasks = items.filter(i => i.type === "backgroundTask" && i.description === description);
  if (!tasks.length) return null;
  const ids = [...new Set(tasks.map(t => t.id as string))];
  const id = ids[ids.length - 1]!;
  const mine = tasks.filter(t => t.id === id);
  const recorded = mine.map(t => t.outputFile).find((f): f is string => typeof f === "string" && f.endsWith(".output"));
  if (recorded) return recorded;
  const parent = mine.map(t => t.parentToolCallId).find((p): p is string => typeof p === "string");
  if (!parent) return null;
  for (const item of items) {
    if (item.id !== parent) continue;
    const path = outputPathIn(typeof item.aggregatedOutput === "string" ? item.aggregatedOutput : null);
    if (path) return path;
  }
  return null;
}
