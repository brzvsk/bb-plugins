import { useEffect, useReducer } from "react";
import { useComposer } from "@get-bb/plugin-sdk/app";

/**
 * `composer.fillThreadDraft(threadId, text)`: open a thread and add a prompt to its composer without
 * sending it. A widget's own composer is the one of its screen (the New thread draft on the project's
 * screen), so the action queues the text here and opens the thread; the bridge, mounted once per window,
 * holds the composer of the route in view and writes the text the moment that composer is the thread's.
 * The write is bb's own `insert`: the text goes in its own paragraph after the draft, and the draft's
 * text, mentions and attachments stay as they were.
 */
type Pending = { threadId: string; text: string; done: (error?: Error) => void };

const pending: Pending[] = [];
const wake = new Set<() => void>();
/** How long an action waits for bb to show the thread's composer before it reports the draft as not written. */
const WAIT_MS = 10_000;

export function fillThreadDraft(navigate: { toThread(threadId: string): void }, threadId: unknown, text: unknown): Promise<void> {
  if (typeof threadId !== "string" || !threadId) return Promise.reject(new Error("fillThreadDraft needs a thread id"));
  if (typeof text !== "string" || !text.trim()) return Promise.reject(new Error("fillThreadDraft needs text"));
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => item.done(new Error("the thread's composer did not open; nothing was written")), WAIT_MS);
    const item: Pending = {
      threadId,
      text,
      done: error => {
        window.clearTimeout(timer);
        const at = pending.indexOf(item);
        if (at < 0) return;
        pending.splice(at, 1);
        if (error) reject(error);
        else resolve();
      },
    };
    pending.push(item);
    wake.forEach(f => f());
    navigate.toThread(threadId);
  });
}

/** Writes queued prompts into the composer of the thread in view (an app overlay; it draws nothing). */
export function ThreadDraftBridge() {
  const composer = useComposer();
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    wake.add(bump);
    return () => void wake.delete(bump);
  }, []);
  const threadId = composer.scope.kind === "thread" ? composer.scope.threadId : null;
  useEffect(() => {
    if (!threadId) return;
    const mine = pending.filter(p => p.threadId === threadId);
    if (!mine.length) return;
    for (const item of mine) {
      try {
        composer.insert(item.text, { at: "end", block: true });
        item.done();
      } catch (error) {
        item.done(error instanceof Error ? error : new Error(String(error)));
      }
    }
    try {
      composer.focus();
    } catch {
      // Focus is a nicety; the draft is written either way.
    }
  }, [composer, threadId, tick]);
  return null;
}
