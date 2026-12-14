import { z } from "zod";
import type { Action } from "./widget";

/**
 * Runs a widget action: a list of calls into bb's public surfaces, by name. The plugin knows no
 * action types of its own; a step names a method on one of the live objects and the plugin calls it.
 *
 *   sdk.<area>.<method>     useSdk(): threads, projects, terminals, environments, hosts, files, plugins…
 *   rpc.<pluginId>.<method> sdk.plugins.callRpc: any plugin's published RPC (`bb plugin rpc list`)
 *   navigate.<method>       useBbNavigate(): toThread, toCompose, openUrl, experimental_openTerminal…
 *   composer.<method>       useComposer() of the screen: insert, replace, focus, submit…
 *
 * Arguments are an object (one argument), an array (spread) or absent. Strings in them may hold
 * `{{path}}` templates; a string that is only a template takes the value as is (an object stays one).
 */
export type Surfaces = {
  shell?: { run: (name: string) => Promise<unknown> };
  sdk: unknown;
  navigate: unknown;
  composer: unknown;
};

export type ActionScope = Record<string, unknown>;

const TEMPLATE = /\{\{\s*([\w.[\]-]+)\s*\}\}/g;

function lookup(scope: ActionScope, path: string): unknown {
  return path
    .replace(/\[(\d+)\]/g, ".$1")
    .split(".")
    .reduce<unknown>((value, key) => (value !== null && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined), scope);
}

/** Fills `{{path}}` templates from the scope, recursively; unknown paths become empty strings. */
export function fill(value: unknown, scope: ActionScope): unknown {
  if (typeof value === "string") {
    const whole = value.match(/^\{\{\s*([\w.[\]-]+)\s*\}\}$/);
    if (whole) return lookup(scope, whole[1]!) ?? "";
    return value.replace(TEMPLATE, (_, path: string) => {
      const found = lookup(scope, path);
      return found === undefined || found === null ? "" : typeof found === "object" ? JSON.stringify(found) : String(found);
    });
  }
  if (Array.isArray(value)) return value.map(v => fill(v, scope));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v, scope)]));
  return value;
}

/** The function a step names, bound to its object, or an error saying what is missing. */
export function resolve(call: string, surfaces: Surfaces): { fn: (...args: unknown[]) => unknown; rpc?: { pluginId: string; method: string } } | { error: string } {
  const [surface, ...path] = call.split(".");
  if (surface === "rpc") {
    const [pluginId, ...method] = path;
    if (!pluginId || !method.length) return { error: `${call}: write rpc.<pluginId>.<method>` };
    const callRpc = (surfaces.sdk as { plugins?: { callRpc?: unknown } }).plugins?.callRpc;
    if (typeof callRpc !== "function") return { error: "this bb has no sdk.plugins.callRpc" };
    return { fn: callRpc.bind((surfaces.sdk as { plugins: object }).plugins), rpc: { pluginId, method: method.join(".") } };
  }
  if (call === "shell.run" && surfaces.shell) return { fn: (...args) => {
    if (args.length !== 1 || typeof args[0] !== "string") throw new Error("Expected one registered command name");
    return surfaces.shell!.run(args[0]);
  } };
  if (surface !== "sdk" && surface !== "navigate" && surface !== "composer") return { error: `${call}: the surface is sdk, rpc, navigate or composer` };
  let owner: unknown = surfaces[surface];
  let value: unknown = owner;
  for (const key of path) {
    owner = value;
    value = value !== null && (typeof value === "object" || typeof value === "function") ? (value as Record<string, unknown>)[key] : undefined;
  }
  if (typeof value !== "function") return { error: `${call}: bb has no such method` };
  return { fn: (value as (...args: unknown[]) => unknown).bind(owner) };
}

/** Plain data a renderer can receive by postMessage. */
function plain(value: unknown): unknown {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
}

/** Asks the author a yes/no question before an action with `confirm`; resolves true to go on. */
export type Ask = (question: string) => Promise<boolean>;

/**
 * Runs the steps in order; each sees the earlier results as `prev` and `steps[i]`. Returns the last
 * result, or null when the author declines `confirm`.
 */
export async function runAction(action: Action, scope: ActionScope, surfaces: Surfaces, ask: Ask): Promise<unknown> {
  if (action.confirm && !(await ask(String(fill(action.confirm, scope))))) return null;
  const results: unknown[] = [];
  let prev: unknown = null;
  for (const [i, step] of action.steps.entries()) {
    const target = resolve(step.call, surfaces);
    if ("error" in target) throw new Error(`step ${i + 1}: ${target.error}`);
    const args = fill(step.args, { ...scope, prev, steps: results });
    try {
      prev = target.rpc
        ? await target.fn({ pluginId: target.rpc.pluginId, method: target.rpc.method, input: args ?? {}, outputSchema: z.unknown() })
        : await target.fn(...(args === undefined ? [] : Array.isArray(args) ? args : [args]));
    } catch (error) {
      throw new Error(`step ${i + 1} (${step.call}): ${error instanceof Error ? error.message : String(error)}`);
    }
    prev = plain(prev);
    results.push(prev);
  }
  return prev;
}

/** What hovering an action shows: its label, or the calls it makes. */
export function describeAction(action: Action): string {
  return action.label ?? action.steps.map(s => s.call).join(" → ");
}

/** Method names reachable on a live object, two levels deep, for the action catalog. */
export function methodsOf(root: unknown, prefix: string, depth = 2): string[] {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const walk = (value: unknown, path: string, level: number) => {
    if (!value || (typeof value !== "object" && typeof value !== "function") || seen.has(value)) return;
    seen.add(value);
    const names = new Set<string>(Object.keys(value));
    for (let proto = Object.getPrototypeOf(value); proto && proto !== Object.prototype && proto !== Function.prototype; proto = Object.getPrototypeOf(proto)) {
      for (const name of Object.getOwnPropertyNames(proto)) if (name !== "constructor") names.add(name);
    }
    for (const name of [...names].sort()) {
      let child: unknown;
      try {
        child = (value as Record<string, unknown>)[name];
      } catch {
        continue;
      }
      if (typeof child === "function") out.push(`${path}.${name}`);
      else if (level < depth && child && typeof child === "object") walk(child, `${path}.${name}`, level + 1);
    }
  };
  walk(root, prefix, 1);
  return out;
}
