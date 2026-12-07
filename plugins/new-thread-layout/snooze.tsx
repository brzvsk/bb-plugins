import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  experimental_THREAD_ACTION_GROUPS,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  experimental_useSidebarThreads,
  type PluginThreadActionRegistration,
  useSdk,
} from "@get-bb/plugin-sdk/app";
import { automationsContract, rescheduleContract, snoozeContract, type Automation } from "./contracts";
import { cronSetTime } from "./model";

/**
 * Snooze: put a thread away until a chosen day and time. It becomes a one-off automation that
 * re-prompts the thread then, asking the agent to recap the goal and the next step. Until it runs,
 * the thread lives under Scheduled like any automation's thread, marked read: putting it away is the
 * author's answer to it. After the run it is back in the lists, unread, with the recap. The same dialog reschedules a scheduled run: a one-off to another
 * day and time, a recurring one to another time of day.
 */

/** Fired after this plugin changes automations, so every list reads them again. */
export const AUTOMATIONS_CHANGED = "ph:automations-changed";
export const automationsChanged = () => window.dispatchEvent(new Event(AUTOMATIONS_CHANGED));

type Target =
  | { kind: "snooze"; threadId: string; projectId: string; day?: string }
  | { kind: "reschedule"; automation: Automation; day?: string };

let current: Target | null = null;
const listeners = new Set<() => void>();
function setTarget(next: Target | null) {
  current = next;
  for (const l of listeners) l();
}
function useTarget(): Target | null {
  return useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export const openSnooze = (threadId: string, projectId: string, day?: string) => setTarget({ kind: "snooze", threadId, projectId, day });
export const openReschedule = (automation: Automation, day?: string) => setTarget({ kind: "reschedule", automation, day });

export const snoozeAction: PluginThreadActionRegistration = {
  id: "snooze",
  title: "Snooze",
  icon: "Clock",
  group: experimental_THREAD_ACTION_GROUPS.organize,
  item: ({ thread }) => (thread.archivedAt ? null : { label: "Snooze…", icon: "Clock", run: () => openSnooze(thread.id, thread.projectId) }),
};

export const SNOOZE_PROMPT =
  "Автор отложил этот тред (snooze) до этого момента. Коротко напомни: какая здесь цель, на чём остановились и какой следующий шаг. Ничего больше не делай.";

const DEFAULT_MODEL: Record<string, string> = { "claude-code": "claude-opus-5-5" };

const pad = (n: number) => String(n).padStart(2, "0");
export const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** "2026-12-03" + "09:00" in local time. */
export const atLocal = (day: string, time: string) => new Date(`${day}T${time}`).getTime();
const timeOf = (at: number) => {
  const d = new Date(at);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** Create a snooze for a thread at a moment; shared by the dialog and dropping a thread on a day. */
export function useCreateSnooze() {
  const { threads } = experimental_useSidebarThreads();
  const overview = experimental_useRpcQuery({ pluginId: "automations", contract: automationsContract, method: "automations_overview", input: null });
  const create = experimental_useRpcMutation({ pluginId: "automations", contract: snoozeContract, method: "automations_create" });
  const sdk = useSdk();
  return useCallback(
    async (threadId: string, projectId: string, runAt: number) => {
      const thread = threads.find(t => t.id === threadId);
      if (!thread) throw new Error("Thread not found");
      // The thread's own agent; the model its other automations use, else the provider's usual one.
      const providerId = thread.providerId;
      const sameProvider = (overview.data?.automations ?? [])
        .map(e => e.automation.execution as { providerId?: string; model?: string } | undefined)
        .find(x => x?.providerId === providerId && x.model);
      const model = sameProvider?.model ?? DEFAULT_MODEL[providerId];
      const agent = model ? { providerId, model } : { providerId: "claude-code", model: DEFAULT_MODEL["claude-code"] };
      await create.mutate({
        projectId,
        name: `${thread.displayTitle}: snooze`.slice(0, 200),
        enabled: true,
        trigger: { triggerType: "once", runAt },
        execution: {
          mode: "agent",
          prompt: SNOOZE_PROMPT,
          ...agent,
          reasoningLevel: "low",
          permissionMode: "auto",
          environment: { type: "project-default" },
          targetThreadId: threadId,
        },
        origin: "app",
      });
      // An unread thread put away would still count on its project's tile while out of sight.
      if (thread.isUnread) await sdk.threads.markRead({ threadId }).catch(() => undefined);
      automationsChanged();
    },
    [threads, overview.data, create, sdk],
  );
}

/** Move a scheduled run: a one-off to a moment, a recurring one to another cron. */
export function useReschedule() {
  const update = experimental_useRpcMutation({ pluginId: "automations", contract: rescheduleContract, method: "automations_update" });
  return useCallback(
    async (a: Automation, trigger: { triggerType: "once"; runAt: number } | { triggerType: "schedule"; cron: string; timezone: string }) => {
      await update.mutate({ projectId: a.projectId, automationId: a.id, trigger });
      automationsChanged();
    },
    [update],
  );
}

/** The dialog, drawn app-wide while a thread is being snoozed or a run rescheduled. */
export function SnoozeDialog() {
  const target = useTarget();
  return target ? (
    <WhenCard key={target.kind === "snooze" ? target.threadId : target.automation.id} target={target} onClose={() => setTarget(null)} />
  ) : null;
}

function WhenCard({ target, onClose }: { target: Target; onClose: () => void }) {
  const { threads } = experimental_useSidebarThreads();
  const createSnooze = useCreateSnooze();
  const reschedule = useReschedule();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const automation = target.kind === "reschedule" ? target.automation : null;
  const recurring = automation?.trigger?.triggerType === "schedule";
  const title = target.kind === "snooze" ? threads.find(t => t.id === target.threadId)?.displayTitle ?? "" : automation!.name;

  // The coming week as day buttons; any other date through the date field.
  const days = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      const label = i === 0 ? "Today" : i === 1 ? "Tomorrow" : d.toLocaleString("en-GB", { weekday: "short" });
      return { value: isoDay(d), label, date: `${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })}` };
    });
  }, []);
  const nextRun = automation?.nextRunAt ?? null;
  const [day, setDay] = useState(target.day ?? (nextRun ? isoDay(new Date(nextRun)) : days[1].value));
  const [time, setTime] = useState(nextRun ? timeOf(nextRun) : "09:00");
  const runAt = atLocal(day, time || "09:00");
  const valid = recurring ? /^\d\d:\d\d$/.test(time) : Number.isFinite(runAt) && runAt > Date.now();

  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [onClose]);

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      if (target.kind === "snooze") await createSnooze(target.threadId, target.projectId, runAt);
      else if (recurring) {
        const [hh, mm] = time.split(":").map(Number);
        const cron = cronSetTime(automation!.trigger?.cron ?? "", hh, mm);
        if (!cron) throw new Error("This schedule's time cannot be changed here");
        await reschedule(automation!, { triggerType: "schedule", cron, timezone: automation!.trigger?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone });
      } else await reschedule(automation!, { triggerType: "once", runAt });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ph-snooze-backdrop" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className="ph-snooze" role="dialog" aria-label={target.kind === "snooze" ? "Snooze thread" : "Reschedule"}>
        <div className="ph-snooze-title">{target.kind === "snooze" ? "Snooze until" : recurring ? "Run at another time" : "Reschedule"}</div>
        <div className="ph-snooze-thread">{title}</div>
        {recurring ? null : (
          <div className="ph-snooze-days">
            {days.map(d => (
              <button key={d.value} type="button" className="ph-snooze-day" aria-pressed={day === d.value} onClick={() => setDay(d.value)}>
                <span>{d.label}</span>
                <span className="ph-snooze-date">{d.date}</span>
              </button>
            ))}
          </div>
        )}
        <div className="ph-snooze-fields">
          {recurring ? null : (
            <input type="date" value={day} min={days[0].value} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Day" />
          )}
          <input type="time" value={time} onChange={e => setTime(e.target.value)} aria-label="Time" />
        </div>
        {error ? <div className="ph-snooze-error">{error}</div> : null}
        <div className="ph-snooze-actions">
          <button type="button" className="ph-snooze-cancel" onClick={onClose}>Cancel</button>
          <button type="button" className="ph-snooze-ok" disabled={!valid || busy} onClick={() => void save()}>
            {target.kind === "snooze" ? "Snooze" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}
