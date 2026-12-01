import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  experimental_THREAD_ACTION_GROUPS,
  experimental_useRpcMutation,
  experimental_useRpcQuery,
  experimental_useRpcRefresh,
  experimental_useSidebarThreads,
  type PluginThreadActionRegistration,
} from "@get-bb/plugin-sdk/app";
import { automationsContract, snoozeContract } from "./contracts";
import { AUTOMATIONS_CHANGED } from "./board";

/**
 * Snooze: put a thread away until a chosen day and time. It becomes a one-off automation that
 * re-prompts the thread then, asking the agent to recap the goal and the next step. Until it runs,
 * the thread lives under Scheduled like any automation's thread; after the run it is back in the
 * lists, unread, with the recap.
 */

type Target = { threadId: string; projectId: string };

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

export const snoozeAction: PluginThreadActionRegistration = {
  id: "snooze",
  title: "Snooze",
  icon: "Clock",
  group: experimental_THREAD_ACTION_GROUPS.organize,
  item: ({ thread }) =>
    thread.archivedAt
      ? null
      : { label: "Snooze…", icon: "Clock", run: () => setTarget({ threadId: thread.id, projectId: thread.projectId }) },
};

export const SNOOZE_PROMPT =
  "Автор отложил этот тред (snooze) до этого момента. Коротко напомни: какая здесь цель, на чём остановились и какой следующий шаг. Ничего больше не делай.";

const DEFAULT_MODEL: Record<string, string> = { "claude-code": "claude-opus-5-5" };

const pad = (n: number) => String(n).padStart(2, "0");
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** The dialog, drawn app-wide while a thread is being snoozed. */
export function SnoozeDialog() {
  const target = useTarget();
  return target ? <SnoozeCard key={target.threadId} target={target} onClose={() => setTarget(null)} /> : null;
}

function SnoozeCard({ target, onClose }: { target: Target; onClose: () => void }) {
  const { threads } = experimental_useSidebarThreads();
  const thread = threads.find(t => t.id === target.threadId) ?? null;
  const overview = experimental_useRpcQuery({ pluginId: "automations", contract: automationsContract, method: "automations_overview", input: null });
  const create = experimental_useRpcMutation({ pluginId: "automations", contract: snoozeContract, method: "automations_create" });
  const { refresh } = experimental_useRpcRefresh();
  const [error, setError] = useState<string | null>(null);

  // The coming week as day buttons, tomorrow picked; any other date through the date field.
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
  const [day, setDay] = useState(days[1].value);
  const [time, setTime] = useState("09:00");
  const runAt = new Date(`${day}T${time || "09:00"}`).getTime();
  const valid = Number.isFinite(runAt) && runAt > Date.now();

  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [onClose]);

  const snooze = async () => {
    if (!valid || !thread) return;
    // The thread's own agent; the model its other automations use, else the provider's usual one.
    const providerId = thread.providerId;
    const sameProvider = (overview.data?.automations ?? [])
      .map(e => e.automation.execution as { providerId?: string; model?: string } | undefined)
      .find(x => x?.providerId === providerId && x.model);
    const model = sameProvider?.model ?? DEFAULT_MODEL[providerId];
    const agent = model ? { providerId, model } : { providerId: "claude-code", model: DEFAULT_MODEL["claude-code"] };
    try {
      setError(null);
      await create.mutate({
        projectId: target.projectId,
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
          targetThreadId: target.threadId,
        },
        origin: "app",
      });
      refresh();
      window.dispatchEvent(new Event(AUTOMATIONS_CHANGED));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="ph-snooze-backdrop" onPointerDown={e => e.target === e.currentTarget && onClose()}>
      <div className="ph-snooze" role="dialog" aria-label="Snooze thread">
        <div className="ph-snooze-title">Snooze until</div>
        <div className="ph-snooze-thread">{thread?.displayTitle ?? ""}</div>
        <div className="ph-snooze-days">
          {days.map(d => (
            <button key={d.value} type="button" className="ph-snooze-day" aria-pressed={day === d.value} onClick={() => setDay(d.value)}>
              <span>{d.label}</span>
              <span className="ph-snooze-date">{d.date}</span>
            </button>
          ))}
        </div>
        <div className="ph-snooze-fields">
          <input type="date" value={day} min={days[0].value} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Day" />
          <input type="time" value={time} onChange={e => setTime(e.target.value)} aria-label="Time" />
        </div>
        {error ? <div className="ph-snooze-error">{error}</div> : null}
        <div className="ph-snooze-actions">
          <button type="button" className="ph-snooze-cancel" onClick={onClose}>Cancel</button>
          <button type="button" className="ph-snooze-ok" disabled={!valid || !thread || create.isPending} onClick={() => void snooze()}>
            Snooze
          </button>
        </div>
      </div>
    </div>
  );
}
