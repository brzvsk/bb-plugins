import type { z } from "zod";
import "./numbers.css";
import type { trendData, gaugeData, chartData, segmentedData, heatmapData } from "./numbers.schema";

export function TrendBody({ data }: { data: z.infer<typeof trendData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function GaugeBody({ data }: { data: z.infer<typeof gaugeData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function ChartBody({ data }: { data: z.infer<typeof chartData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function SegmentedBody({ data }: { data: z.infer<typeof segmentedData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}

export function HeatmapBody({ data }: { data: z.infer<typeof heatmapData> }) {
  return <ul className="pw-rows">{data.items.map((item, i) => <li key={i} className="pw-row"><span className="pw-label">{item.label}</span></li>)}</ul>;
}
