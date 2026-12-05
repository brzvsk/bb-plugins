import type { z } from "zod";
import "./progress.css";
import type { progressData, quotaData, countdownData, stepsData, calendarData } from "./progress.schema";

export function ProgressBody({ data }: { data: z.infer<typeof progressData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function QuotaBody({ data }: { data: z.infer<typeof quotaData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function CountdownBody({ data }: { data: z.infer<typeof countdownData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function StepsBody({ data }: { data: z.infer<typeof stepsData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function CalendarBody({ data }: { data: z.infer<typeof calendarData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}
