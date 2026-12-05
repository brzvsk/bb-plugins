import { useContext, type CSSProperties } from "react";
import type { z } from "zod";
import "./progress.css";
import { ActArrow, ActContext, SeparatorLine, rowAction, useNow } from "../plate";
import { isSeparator } from "../schema-base";
import { dateTimeText, dayKey, dayText, loudest, monthGrid, parseTime, progressText, progressTone, quotaText, quotaTone, relative, share, spanText, splitSpan, upcoming } from "./progress.math";
import type { progressData, quotaData, countdownData, stepsData, calendarData } from "./progress.schema";

const width = (f: number): CSSProperties => ({ width: `${(f * 100).toFixed(1)}%` });

export function ProgressBody({ data }: { data: z.infer<typeof progressData> }) {
  const ctx = useContext(ActContext);
  return (
    <div className="pw-bars">
      {data.items.map((item, i) => {
        if (isSeparator(item)) return <SeparatorLine key={i} item={item} />;
        const shown = item.value ?? progressText(item.done, item.total);
        const tone = item.tone ?? progressTone(item.done, item.total);
        return (
          <div key={i} className="pw-bar-item" title={item.detail} {...rowAction(ctx, { ...item, value: shown })}>
            <div className="pw-row">
              <span className="pw-label">{item.label}</span>
              <span className="pw-value" data-pw-tone={item.tone}>
                {shown}
              </span>
              {item.action ? <ActArrow /> : null}
            </div>
            <div className="pw-bar">
              <i data-pw-tone={tone} style={width(share(item.done, item.total ?? 100))} />
            </div>
            {item.detail || item.eta ? (
              <div className="pw-bar-sub">
                <span>{item.detail}</span>
                <span>{item.eta}</span>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

export function QuotaBody({ data }: { data: z.infer<typeof quotaData> }) {
  const ctx = useContext(ActContext);
  return (
    <div className="pw-bars">
      {data.items.map((item, i) => {
        if (isSeparator(item)) return <SeparatorLine key={i} item={item} />;
        const warnAt = item.warnAt ?? 80;
        const pct = Math.round((item.used / item.limit) * 100);
        const tone = item.tone ?? quotaTone(item.used, item.limit, warnAt, item.badAt);
        const shown = item.value ?? quotaText(item.used, item.limit, item.unit);
        const sub = item.note || item.reset || pct >= warnAt;
        return (
          <div key={i} className="pw-bar-item" {...rowAction(ctx, { ...item, value: shown, detail: [`${pct}%`, item.note, item.reset].filter(Boolean).join(" · ") })}>
            <div className="pw-row">
              <span className="pw-label">{item.label}</span>
              <span className="pw-value" data-pw-tone={tone}>
                {shown}
              </span>
              {item.action ? <ActArrow /> : null}
            </div>
            <div className="pw-bar">
              <i data-pw-tone={tone} style={width(share(item.used, item.limit))} />
              <span className="pw-mark" style={{ left: `${warnAt}%` }} title={`warns at ${warnAt}%`} />
            </div>
            {sub ? (
              <div className="pw-bar-sub">
                <span>{[`${pct}%`, item.note].filter(Boolean).join(" · ")}</span>
                <span>{item.reset}</span>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

const pad = (n: number) => String(n).padStart(2, "0");

export function CountdownBody({ data }: { data: z.infer<typeof countdownData> }) {
  const ctx = useContext(ActContext);
  const target = parseTime(data.target);
  // Seconds matter only in the last hour; otherwise a tick every 15 s keeps minutes honest.
  const probe = Date.now();
  const now = useNow(Math.abs(target - probe) < 3_600_000 ? 1000 : 15_000);
  const left = target - now;
  const passed = left <= 0;
  const span = splitSpan(left);
  const boxes =
    span.days > 0
      ? [
          [String(span.days), span.days === 1 ? "day" : "days"],
          [pad(span.hours), "hours"],
          [pad(span.minutes), "min"],
        ]
      : [
          [pad(span.hours), "hours"],
          [pad(span.minutes), "min"],
          [pad(span.seconds), "sec"],
        ];
  const pastTone = data.past === "overdue" ? "bad" : "neutral";
  const start = data.start ? parseTime(data.start) : null;
  const gone = start !== null && target > start ? share(now - start, target - start) : null;
  const state = passed
    ? data.past === "overdue"
      ? `overdue by ${spanText(left)}`
      : `passed ${spanText(left)} ago`
    : gone !== null
      ? `${data.span ? `${data.span} ` : ""}${Math.round(gone * 100)}% gone`
      : relative(target, now);
  return (
    <div className="pw-countdown" data-pw-past={passed ? pastTone : undefined}>
      <div className="pw-count" aria-label={passed ? state : relative(target, now)}>
        {boxes.map(([n, unit]) => (
          <div key={unit}>
            <b>{n}</b>
            <span>{unit}</span>
          </div>
        ))}
      </div>
      <div className="pw-row">
        <span className="pw-label pw-count-target" title={dateTimeText(target)}>
          {data.label ?? dateTimeText(target)}
        </span>
        <span className="pw-value" data-pw-tone={passed ? pastTone : undefined}>
          {state}
        </span>
      </div>
      {gone !== null ? (
        <div className="pw-bar pw-count-span">
          <i data-pw-tone={passed ? pastTone : undefined} style={width(gone)} />
        </div>
      ) : null}
      {data.items?.length ? (
        <ul className="pw-rows pw-count-rows">
          {data.items.map((item, i) => {
            const when = relative(parseTime(item.at), now);
            return (
              <li key={i} className="pw-row" title={dateTimeText(parseTime(item.at))} {...rowAction(ctx, { ...item, value: when })}>
                <span className="pw-dot" data-pw-tone={item.tone ?? "neutral"} aria-hidden />
                <span className="pw-label">{item.label}</span>
                <span className="pw-value" data-pw-tone={item.tone}>
                  {when}
                </span>
                {item.action ? <ActArrow /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

const CHECK = <path d="M20 6 9 17l-5-5" />;
const CROSS = <path d="M18 6 6 18M6 6l12 12" />;

export function StepsBody({ data }: { data: z.infer<typeof stepsData> }) {
  const ctx = useContext(ActContext);
  const noted = data.items.find(s => s.status === "blocked" && s.note) ?? data.items.find(s => s.status === "current" && s.note);
  return (
    <>
      <div className="pw-steps">
        {data.items.map((step, i) => {
          const status = step.status ?? "pending";
          return (
            <div key={i} className="pw-step" data-pw-status={status} title={[`${step.label}: ${status}`, step.note].filter(Boolean).join("\n")} {...rowAction(ctx, { ...step, value: status, detail: step.note })}>
              <div className="pw-node">
                {status === "done" || status === "blocked" ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    {status === "done" ? CHECK : CROSS}
                  </svg>
                ) : null}
              </div>
              <span>{step.label}</span>
            </div>
          );
        })}
      </div>
      {noted ? (
        <div className="pw-step-note" data-pw-tone={noted.status === "blocked" ? "bad" : "info"} {...rowAction(ctx, { ...noted, value: noted.status, detail: noted.note })}>
          <b>{noted.status === "blocked" ? `${noted.label} blocked:` : `${noted.label}:`}</b> {noted.note}
        </div>
      ) : null}
    </>
  );
}

const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

export function CalendarBody({ data }: { data: z.infer<typeof calendarData> }) {
  const ctx = useContext(ActContext);
  const now = useNow(60_000);
  const today = dayKey(new Date(now));
  const month = data.month ?? today.slice(0, 7);
  const byDay = new Map<string, typeof data.events>();
  for (const e of data.events) byDay.set(e.date, [...(byDay.get(e.date) ?? []), e]);
  const next = upcoming(data.events, today, data.upcoming ?? 3);
  return (
    <>
      <div className="pw-cal">
        {WEEKDAYS.map((h, i) => (
          <div key={`h${i}`} className="pw-cal-h">
            {h}
          </div>
        ))}
        {monthGrid(month).map(cell => {
          const events = cell.inMonth ? byDay.get(cell.key) : undefined;
          const when = !cell.inMonth ? "out" : cell.key === today ? "today" : cell.key < today ? "past" : undefined;
          return (
            <div key={cell.key} className="pw-cal-d" data-pw-day={when} title={events?.map(e => (e.time ? `${e.time} ${e.title}` : e.title)).join("\n")}>
              {cell.day}
              {events ? <i data-pw-tone={loudest(events.map(e => e.tone))} /> : null}
            </div>
          );
        })}
      </div>
      {next.length ? (
        <ul className="pw-rows pw-cal-ev">
          {next.map((e, i) => {
            const when = [e.date === today ? "Today" : dayText(e.date), e.time].filter(Boolean).join(" · ");
            return (
              <li key={i} className="pw-row" {...rowAction(ctx, { ...e, value: when })}>
                <span className="pw-dot" data-pw-tone={e.tone ?? "neutral"} aria-hidden />
                <span className="pw-label">{e.title}</span>
                <span className="pw-value">{when}</span>
                {e.action ? <ActArrow /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </>
  );
}
