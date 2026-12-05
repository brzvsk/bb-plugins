import type { z } from "zod";
import "./content.css";
import type { timelineData, tableData, imageData, checklistData, launcherData } from "./content.schema";

export function TimelineBody({ data }: { data: z.infer<typeof timelineData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function TableBody({ data }: { data: z.infer<typeof tableData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function ImageBody({ data }: { data: z.infer<typeof imageData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function ChecklistBody({ data }: { data: z.infer<typeof checklistData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function LauncherBody({ data }: { data: z.infer<typeof launcherData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}
