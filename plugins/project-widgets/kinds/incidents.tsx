import { useContext, useLayoutEffect, useRef } from "react";
import type { z } from "zod";
import "./incidents.css";
import { ActArrow, ActContext, SeparatorLine, rowAction } from "../plate";
import { isSeparator } from "../schema-base";
import {
  HEALTH,
  JOB_TONE,
  SEVERITY,
  barWidths,
  boardNote,
  isOver,
  jobDuration,
  runStatus,
  severityCounts,
  type healthData,
  type pipelineData,
  type findingsData,
  type boardData,
  type logsData,
} from "./incidents.schema";

/**
 * Rows hand the action their own fields plus `value`/`detail` words, so `{{source}}` (built from
 * label/title, value, detail, note) reads as the row does on screen.
 */
const asRow = <T extends object>(item: T, words: { value?: string; detail?: string; note?: string }) =>
  ({ ...item, ...Object.fromEntries(Object.entries(words).filter(([, v]) => v)) }) as Record<string, unknown> & T;

const dotLine = (...parts: (string | number | undefined)[]) => parts.filter(p => p !== undefined && p !== "").join(" · ");

export function HealthBody({ data }: { data: z.infer<typeof healthData> }) {
  const ctx = useContext(ActContext);
  return (
    <ul className="pw-rows pw-health">
      {data.items.map((item, i) => {
        if (isSeparator(item)) return <SeparatorLine key={i} item={item} as="li" />;
        const state = HEALTH[item.state];
        const facts = dotLine(item.owner, item.due ? `due ${item.due}` : undefined);
        const detail = dotLine(facts, item.note);
        return (
          <li key={i} className="pw-health-row" {...rowAction(ctx, asRow(item, { value: state.label, detail: facts }))}>
            <div className="pw-health-line">
              <span className="pw-dot" data-pw-tone={state.tone} aria-hidden />
              <span className="pw-label">{item.label}</span>
              <span className="pw-pill" data-pw-tone={state.tone}>
                {state.label}
              </span>
              {item.action ? <ActArrow /> : null}
            </div>
            {detail ? (
              <div className="pw-detail" title={detail}>
                {detail}
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function JobIcon({ status }: { status: keyof typeof JOB_TONE }) {
  switch (status) {
    case "passed":
      return (
        <svg className="pw-job-ico" viewBox="0 0 16 16" aria-label="passed">
          <circle cx="8" cy="8" r="7" fill="var(--pw-good)" />
          <path d="m4.8 8.2 2.2 2.2 4.2-4.6" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "failed":
      return (
        <svg className="pw-job-ico" viewBox="0 0 16 16" aria-label="failed">
          <circle cx="8" cy="8" r="7" fill="var(--pw-bad)" />
          <path d="m5.5 5.5 5 5m0-5-5 5" fill="none" stroke="#fff" strokeWidth="1.6" strokeLinecap="round" />
        </svg>
      );
    case "running":
      return (
        <svg className="pw-job-ico pw-job-spin" viewBox="0 0 16 16" aria-label="running">
          <circle cx="8" cy="8" r="6" fill="none" stroke="var(--pw-track)" strokeWidth="2" />
          <path d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="var(--pw-info)" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case "queued":
      return (
        <svg className="pw-job-ico" viewBox="0 0 16 16" aria-label="queued">
          <circle cx="8" cy="8" r="6" fill="none" stroke="var(--pw-faint)" strokeWidth="1.5" strokeDasharray="2.5 2.2" />
        </svg>
      );
    case "skipped":
      return (
        <svg className="pw-job-ico" viewBox="0 0 16 16" aria-label="skipped">
          <circle cx="8" cy="8" r="6" fill="none" stroke="var(--pw-faint)" strokeWidth="1.5" />
          <path d="m4 12 8-8" stroke="var(--pw-faint)" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function PipelineBody({ data }: { data: z.infer<typeof pipelineData> }) {
  const ctx = useContext(ActContext);
  const status = runStatus(data);
  const widths = barWidths(data.jobs);
  const what = dotLine(data.commit, data.message);
  return (
    <div className="pw-pipeline">
      {what || data.branch ? (
        <div className="pw-pipe-sum" title={dotLine(data.branch, what, status)}>
          <span className="pw-dot" data-pw-tone={JOB_TONE[status]} aria-label={status} />
          <span className="pw-label">{what || status}</span>
          {data.branch ? <span className="pw-time">{data.branch}</span> : null}
        </div>
      ) : null}
      {data.jobs.map((job, i) => {
        const time = job.duration !== undefined ? jobDuration(job.duration) : "—";
        return (
          <div
            key={i}
            className="pw-job"
            data-pw-status={job.status}
            title={job.detail}
            {...rowAction(ctx, asRow(job, { value: job.duration !== undefined ? `${job.status}, ${time}` : job.status }))}
          >
            <JobIcon status={job.status} />
            <span className="pw-label">{job.label}</span>
            <span className="pw-job-bar">{widths[i] ? <i data-pw-tone={JOB_TONE[job.status]} style={{ width: `${widths[i]}%` }} /> : null}</span>
            <span className="pw-time">{time}</span>
            {job.action ? <ActArrow /> : null}
          </div>
        );
      })}
    </div>
  );
}

export function FindingsBody({ data }: { data: z.infer<typeof findingsData> }) {
  const ctx = useContext(ActContext);
  const counts = severityCounts(data);
  return (
    <div className="pw-findings">
      {counts.length ? (
        <div className="pw-sev-sum">
          {counts.map(c => (
            <span key={c.severity} className="pw-pill" data-pw-sev={c.severity}>
              {c.count.toLocaleString()} {c.severity}
            </span>
          ))}
        </div>
      ) : null}
      {data.items.map((item, i) => {
        if (isSeparator(item)) return <SeparatorLine key={i} item={item} />;
        const side = item.count !== undefined ? `${item.count.toLocaleString()}×` : item.note;
        return (
          <div key={i} className="pw-find" {...rowAction(ctx, asRow(item, { value: item.severity, detail: item.location, note: side }))}>
            <span className="pw-sev" data-pw-sev={item.severity} title={item.severity}>
              {SEVERITY[item.severity].badge}
            </span>
            <div className="pw-find-body">
              <div className="pw-item-line">
                <span className="pw-label" title={item.title}>
                  {item.title}
                </span>
                {side ? <span className="pw-time">{side}</span> : null}
                {item.action ? <ActArrow /> : null}
              </div>
              {item.location ? (
                <div className="pw-detail" title={item.location}>
                  {item.location}
                </div>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function BoardBody({ data }: { data: z.infer<typeof boardData> }) {
  const ctx = useContext(ActContext);
  const note = boardNote(data);
  return (
    <div className="pw-board">
      <div className="pw-board-cols" style={{ gridTemplateColumns: `repeat(${data.columns.length}, minmax(0, 1fr))` }}>
        {data.columns.map((col, i) => {
          const over = isOver(col);
          const tone = over ? (col.tone === "bad" ? "bad" : "warn") : col.tone;
          const limit = col.limit !== undefined ? `WIP limit ${col.limit}` : undefined;
          return (
            <div key={i} className="pw-board-col" data-pw-tone={tone} data-pw-over={over || undefined} title={dotLine(col.label, limit)} {...rowAction(ctx, asRow(col, { value: String(col.count), detail: limit }))}>
              <div className="pw-board-n">{col.count.toLocaleString()}</div>
              <div className="pw-board-l">{col.label}</div>
            </div>
          );
        })}
      </div>
      {note || data.aside ? (
        <div className="pw-board-foot">
          <span className="pw-board-note" title={note ?? undefined}>
            {note}
          </span>
          {data.aside ? <span className="pw-time">{data.aside}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** The tail stays pinned to its newest line unless someone has scrolled up to read. */
export function LogsBody({ data }: { data: z.infer<typeof logsData> }) {
  const box = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  useLayoutEffect(() => {
    if (box.current && pinned.current) box.current.scrollTop = box.current.scrollHeight;
  }, [data.lines]);
  if (!data.lines.length) return <div className="pw-empty">No lines</div>;
  return (
    <div
      ref={box}
      className="pw-logs"
      onScroll={e => {
        const el = e.currentTarget;
        pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
      }}
    >
      {data.lines.map((line, i) => (
        <div key={i} className="pw-log" data-pw-level={line.level} title={dotLine(line.time, line.level?.toUpperCase(), line.text)}>
          {line.time ? <span className="pw-log-time">{line.time}</span> : null}
          <span className="pw-log-level">{line.level?.toUpperCase()}</span>
          <span className="pw-log-text">{line.text}</span>
        </div>
      ))}
    </div>
  );
}
