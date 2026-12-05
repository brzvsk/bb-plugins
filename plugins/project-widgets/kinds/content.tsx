import { useContext } from "react";
import type { z } from "zod";
import { experimental_Icon as Icon } from "@get-bb/plugin-sdk/app";
import { describeAction } from "../actions";
import { ActArrow, ActContext, SeparatorLine, rowAction } from "../plate";
import { isSeparator } from "../schema-base";
import "./content.css";
import type { timelineData, tableData, imageData, checklistData, launcherData } from "./content.schema";

type TableData = z.infer<typeof tableData>;
type Cell = TableData["rows"][number]["cells"][number];

const cellValue = (cell: Cell | undefined) => (cell === undefined ? "" : typeof cell === "string" ? cell : cell.value);

/** What a table row's action sees as `{{row.*}}`: the first cell as its label, the rest as "column value" pairs, and every cell. */
export function tableRowScope(columns: TableData["columns"], row: TableData["rows"][number]) {
  const cells = columns.map((_, i) => cellValue(row.cells[i]));
  const value = columns
    .slice(1)
    .map((col, i) => (cells[i + 1] ? [col.label, cells[i + 1]].filter(Boolean).join(" ") : ""))
    .filter(Boolean)
    .join(" · ");
  return { label: cells[0] ?? "", value, cells, action: row.action };
}

/** "4 / 7": the done items of a checklist over all of them, separators not counted. */
export function checklistCount(items: z.infer<typeof checklistData>["items"]): { done: number; total: number } {
  const rows = items.filter(item => !isSeparator(item)) as { done?: boolean }[];
  return { done: rows.filter(r => r.done).length, total: rows.length };
}

export function TimelineBody({ data }: { data: z.infer<typeof timelineData> }) {
  const ctx = useContext(ActContext);
  return (
    <ul className="pw-tl">
      {data.items.map((item, i) =>
        isSeparator(item) ? (
          <SeparatorLine key={i} item={item} as="li" />
        ) : (
          <li key={i} className="pw-tl-item" {...rowAction(ctx, item)}>
            <span className="pw-dot" data-pw-tone={item.tone ?? "neutral"} aria-hidden />
            <span className="pw-label">{item.title}</span>
            {item.time ? <span className="pw-time">{item.time}</span> : null}
            {item.action ? <ActArrow /> : null}
            {item.detail ? (
              <span className="pw-detail" data-pw-quiet>
                {item.detail}
              </span>
            ) : null}
          </li>
        ),
      )}
    </ul>
  );
}

export function TableBody({ data }: { data: TableData }) {
  const ctx = useContext(ActContext);
  const align = (i: number) => data.columns[i]!.align ?? (i === 0 ? "left" : "right");
  return (
    <table className="pw-table">
      {data.columns.length > 1 ? (
        <colgroup>
          <col style={{ width: data.columns.length > 2 ? "46%" : "60%" }} />
        </colgroup>
      ) : null}
      {data.columns.some(c => c.label) ? (
        <thead>
          <tr>
            {data.columns.map((col, i) => (
              <th key={i} data-pw-align={align(i)}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
      ) : null}
      <tbody>
        {data.rows.map((row, r) => (
          <tr key={r} {...rowAction(ctx, tableRowScope(data.columns, row))}>
            {data.columns.map((col, i) => {
              const cell = row.cells[i];
              const tone = typeof cell === "object" ? cell.tone : undefined;
              const value = cellValue(cell);
              return (
                <td key={i} data-pw-align={align(i)} data-pw-mono={col.mono || undefined} data-pw-tone={tone} title={value}>
                  {value}
                  {i === data.columns.length - 1 && row.action ? <ActArrow /> : null}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ImageBody({ data }: { data: z.infer<typeof imageData> }) {
  const img = <img src={data.src} alt={data.alt ?? data.caption ?? ""} loading="lazy" referrerPolicy="no-referrer" draggable={false} />;
  return (
    <figure className="pw-img-fig">
      <div className="pw-img">
        {data.url ? (
          <a href={data.url} target="_blank" rel="noreferrer" title={data.url}>
            {img}
          </a>
        ) : (
          img
        )}
        {data.badge ? <span className="pw-img-badge">{data.badge}</span> : null}
      </div>
      {data.caption ? <figcaption className="pw-img-caption">{data.caption}</figcaption> : null}
    </figure>
  );
}

export function ChecklistBody({ data }: { data: z.infer<typeof checklistData> }) {
  const ctx = useContext(ActContext);
  const { done, total } = checklistCount(data.items);
  return (
    <div className="pw-ck">
      {total ? (
        <div className="pw-ck-count">
          <span>
            {done} / {total}
          </span>
          <span className="pw-ck-bar" aria-hidden>
            <i style={{ width: `${(done / total) * 100}%` }} />
          </span>
        </div>
      ) : null}
      <ul className="pw-rows">
        {data.items.map((item, i) =>
          isSeparator(item) ? (
            <SeparatorLine key={i} item={item} as="li" />
          ) : (
            <li key={i} className="pw-check" data-pw-done={item.done || undefined} {...rowAction(ctx, item)}>
              <span className="pw-box" role="checkbox" aria-checked={!!item.done} aria-label={item.label}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              </span>
              <span className="pw-label">{item.label}</span>
              {item.note ? (
                <span className="pw-value" data-pw-tone={item.tone}>
                  {item.note}
                </span>
              ) : null}
              {item.owner ? <span className="pw-value pw-ck-owner">{item.owner}</span> : null}
              {item.action ? <ActArrow /> : null}
            </li>
          ),
        )}
      </ul>
    </div>
  );
}

export function LauncherBody({ data }: { data: z.infer<typeof launcherData> }) {
  const ctx = useContext(ActContext);
  return (
    <div className="pw-launch">
      {data.items.map((item, i) => (
        <button
          key={i}
          type="button"
          data-pw-tone={item.tone}
          title={describeAction(item.action)}
          disabled={!ctx}
          onClick={() => void ctx?.act(item.action, ctx.widget, item).catch(() => {})}
        >
          <Icon name={item.icon ?? "Zap"} fallback="Zap" aria-hidden />
          <span>{item.label}</span>
        </button>
      ))}
    </div>
  );
}
