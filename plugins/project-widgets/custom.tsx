import { useEffect, useMemo, useRef, useState } from "react";
import { experimental_useRpcQuery } from "@get-bb/plugin-sdk/app";
import { rpcContract } from "./contract";
import type { Action, WidgetView } from "./widget";

/**
 * A `custom` widget: the HTML of a renderer an agent registered, in an iframe that may run scripts but
 * has no same-origin access to bb and no network (CSP). The card posts the widget's value in; the
 * renderer posts its height and `act` requests out. Its API is `window.widget` (see the skill).
 */
const SANDBOX = "allow-scripts";
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
const THEME_VARS = ["--foreground", "--muted-foreground", "--border", "--popover", "--background", "--state-hover", "--primary"];
const MIN_HEIGHT = 16;
const MAX_HEIGHT = 600;

const RUNTIME = `(function () {
  var handlers = [], current = null;
  window.widget = {
    get value() { return current && current.value; },
    get title() { return current && current.title; },
    get updatedAt() { return current && current.updatedAt; },
    onUpdate: function (fn) { handlers.push(fn); if (current) fn(current); },
    act: function (prompt, context) {
      parent.postMessage({ source: "pw-renderer", type: "act", prompt: String(prompt), context: context == null ? undefined : String(context) }, "*");
    }
  };
  addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== parent || !m || m.source !== "pw-host" || m.type !== "update") return;
    current = m;
    handlers.forEach(function (h) { try { h(m); } catch (err) { console.error(err); } });
  });
  function report() { parent.postMessage({ source: "pw-renderer", type: "height", height: document.documentElement.scrollHeight }, "*"); }
  new ResizeObserver(report).observe(document.documentElement);
  addEventListener("load", report);
})();`;

function themeCss(): string {
  const style = getComputedStyle(document.documentElement);
  const vars = THEME_VARS.map(name => `${name}: ${style.getPropertyValue(name).trim() || "initial"};`).join(" ");
  return `:root { ${vars} --good: #30a46c; --warn: #d9822b; --bad: #e5484d; --info: #3b82f6; color-scheme: dark light; }
html, body { margin: 0; background: transparent; color: var(--foreground); font: 12px/1.4 -apple-system, BlinkMacSystemFont, "Inter", sans-serif; }`;
}

export function buildSrcdoc(html: string, css: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${css}</style><script>${RUNTIME}</script></head><body>${html}</body></html>`;
}

/** Validates what a renderer asks the card to do; anything else is dropped. */
export function readRendererMessage(data: unknown): { type: "height"; height: number } | { type: "act"; action: Action } | null {
  if (!data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  if (m.source !== "pw-renderer") return null;
  if (m.type === "height" && typeof m.height === "number" && Number.isFinite(m.height)) {
    return { type: "height", height: Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(m.height))) };
  }
  if (m.type === "act" && typeof m.prompt === "string" && m.prompt.trim() && m.prompt.length <= 2000) {
    const context = typeof m.context === "string" && m.context.length <= 2000 ? m.context : undefined;
    return { type: "act", action: { prompt: m.prompt, ...(context ? { context } : {}) } };
  }
  return null;
}

export function CustomWidget({ widget, onAct }: { widget: WidgetView; onAct: (action: Action) => void }) {
  const doc = widget.doc?.kind === "custom" ? widget.doc : null;
  const name = doc?.data.renderer ?? "";
  const query = experimental_useRpcQuery({ contract: rpcContract, method: "renderer", input: { name }, enabled: !!name });
  const renderer = query.data?.renderer ?? null;
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(MIN_HEIGHT);
  // The document changes only with the renderer; data goes in by message, so the frame keeps its state.
  const srcdoc = useMemo(() => (renderer ? buildSrcdoc(renderer.html, themeCss()) : ""), [renderer?.html]);

  const post = () =>
    frame.current?.contentWindow?.postMessage({ source: "pw-host", type: "update", value: doc?.data.value ?? null, title: doc?.title, updatedAt: widget.updatedAt }, "*");
  useEffect(post, [doc, widget.updatedAt]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const message = readRendererMessage(e.data);
      if (message?.type === "height") setHeight(message.height);
      else if (message?.type === "act") onAct(message.action);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onAct]);

  if (!doc) return null;
  if (query.isLoading) return null;
  if (!renderer) return <div className="pw-error">Renderer «{name}» is not registered</div>;
  return <iframe ref={frame} className="pw-frame" title={doc.title} sandbox={SANDBOX} srcDoc={srcdoc} onLoad={post} style={{ height }} />;
}
