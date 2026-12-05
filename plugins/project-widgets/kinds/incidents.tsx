import type { z } from "zod";
import "./incidents.css";
import type { healthData, pipelineData, findingsData, boardData, logsData } from "./incidents.schema";

export function HealthBody({ data }: { data: z.infer<typeof healthData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function PipelineBody({ data }: { data: z.infer<typeof pipelineData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function FindingsBody({ data }: { data: z.infer<typeof findingsData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function BoardBody({ data }: { data: z.infer<typeof boardData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function LogsBody({ data }: { data: z.infer<typeof logsData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}
