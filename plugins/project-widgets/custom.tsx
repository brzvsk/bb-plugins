import { useEffect, useMemo, useRef, useState } from "react";
import { experimental_useRpcQuery } from "@get-bb/plugin-sdk/app";
import { rpcContract } from "./contract";
import { actionSchema, describeIssues, type Action, type WidgetView } from "./widget";

/**
 * A `custom` widget: the HTML of a renderer an agent registered, in an iframe that may run scripts but
 * has no same-origin access to bb and no network (CSP). The card posts the widget's value in; the
 * renderer posts its height out, and actions: `widget.do(action)` and `widget.call(name, args)` run
 * through the card's action runner (bb's sdk, rpc, navigate, composer) and resolve with the result.
 */
const SANDBOX = "allow-scripts";
const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:";
const THEME_VARS = ["--foreground", "--muted-foreground", "--border", "--popover", "--background", "--state-hover", "--primary"];
const MIN_HEIGHT = 16;
const MAX_HEIGHT = 600;

const RUNTIME = `(function () {
  var handlers = [], current = null, pending = {}, seq = 0;
  function request(action) {
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      pending[id] = { resolve: resolve, reject: reject };
      parent.postMessage({ source: "pw-renderer", type: "do", id: id, action: action }, "*");
    });
  }
  window.widget = {
    get value() { return current && current.value; },
    get title() { return current && current.title; },
    get updatedAt() { return current && current.updatedAt; },
    onUpdate: function (fn) { handlers.push(fn); if (current) fn(current); },
    do: function (action) { return request(action); },
    call: function (call, args) { return request({ steps: [args === undefined ? { call: call } : { call: call, args: args }] }); }
  };
  addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== parent || !m || m.source !== "pw-host") return;
    if (m.type === "update") {
      current = m;
      handlers.forEach(function (h) { try { h(m); } catch (err) { console.error(err); } });
    } else if (m.type === "result" && pending[m.id]) {
      var p = pending[m.id]; delete pending[m.id];
      if (m.ok) p.resolve(m.value); else p.reject(new Error(m.error));
    }
  });
  function report() {
    var body = document.body;
    parent.postMessage({ source: "pw-renderer", type: "height", height: document.documentElement.scrollHeight, width: body ? Math.ceil(body.getBoundingClientRect().width) : 0 }, "*");
  }
  new ResizeObserver(report).observe(document.documentElement);
  if (document.body) new ResizeObserver(report).observe(document.body);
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
export function readRendererMessage(
  data: unknown,
): { type: "height"; height: number; width: number } | { type: "do"; id: number; action: Action } | { type: "invalid"; id: number; error: string } | null {
  if (!data || typeof data !== "object") return null;
  const m = data as Record<string, unknown>;
  if (m.source !== "pw-renderer") return null;
  if (m.type === "height" && typeof m.height === "number" && Number.isFinite(m.height)) {
    const width = typeof m.width === "number" && Number.isFinite(m.width) ? Math.max(0, Math.ceil(m.width)) : 0;
    return { type: "height", height: Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Math.ceil(m.height))), width };
  }
  if (m.type === "do" && typeof m.id === "number") {
    const parsed = actionSchema.safeParse(m.action);
    return parsed.success ? { type: "do", id: m.id, action: parsed.data } : { type: "invalid", id: m.id, error: describeIssues(parsed.error) };
  }
  return null;
}

export function CustomWidget({ widget, onAct }: { widget: WidgetView; onAct: (action: Action) => Promise<unknown> }) {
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
      const target = frame.current?.contentWindow;
      if (!target || e.source !== target) return;
      const message = readRendererMessage(e.data);
      const reply = (id: number, ok: boolean, payload: { value?: unknown; error?: string }) =>
        target.postMessage({ source: "pw-host", type: "result", id, ok, ...payload }, "*");
      if (message?.type === "height") setHeight(message.height);
      else if (message?.type === "invalid") reply(message.id, false, { error: message.error });
      else if (message?.type === "do")
        onAct(message.action).then(
          value => reply(message.id, true, { value }),
          error => reply(message.id, false, { error: error instanceof Error ? error.message : String(error) }),
        );
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onAct]);

  if (!doc) return null;
  if (query.isLoading) return null;
  if (!renderer) return <div className="pw-error">Renderer «{name}» is not registered</div>;
  return <iframe ref={frame} className="pw-frame" title={doc.title} sandbox={SANDBOX} srcDoc={srcdoc} onLoad={post} style={{ height }} />;
}

const BADGE_HEIGHT = 16;
const BADGE_MAX_WIDTH = 96;

/**
 * A widget's HTML badge beside its title: the document's own HTML in the renderers' sandbox, one line high
 * (16 px) and as wide as its content up to 96 px. It shows state only; it gets no actions.
 */
export function BadgeFrame({ html, title }: { html: string; title: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [width, setWidth] = useState(BADGE_HEIGHT);
  const srcdoc = useMemo(() => buildSrcdoc(html, `${themeCss()} body { display: inline-flex; align-items: center; height: ${BADGE_HEIGHT}px; white-space: nowrap; overflow: hidden; }`), [html]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!frame.current?.contentWindow || e.source !== frame.current.contentWindow) return;
      const message = readRendererMessage(e.data);
      if (message?.type === "height" && message.width > 0) setWidth(Math.min(BADGE_MAX_WIDTH, message.width));
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return <iframe ref={frame} className="pw-badge-frame" title={title} sandbox={SANDBOX} srcDoc={srcdoc} style={{ width, height: BADGE_HEIGHT }} />;
}
