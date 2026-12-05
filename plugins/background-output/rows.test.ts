// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { descriptionOf, findOutputFile, markNames, outputPathIn, rowFor, NAME_ATTR } from "./rows";

describe("descriptionOf", () => {
  it("reads commands and agents, not the banner's plural toggle", () => {
    expect(descriptionOf("Background command: Watch swipe log")).toBe("Watch swipe log");
    expect(descriptionOf("Background agent: Port Burn · Model opus")).toBe("Port Burn");
    expect(descriptionOf("Background commands")).toBeNull();
    expect(descriptionOf(null)).toBeNull();
  });
});

describe("rowFor", () => {
  it("finds the row under a click but leaves its Stop button alone", () => {
    document.body.innerHTML = `<div><div><div aria-label="Background command: Tail"><span id="t">Tail</span><button id="s">Stop</button></div></div></div>`;
    const row = rowFor(document.getElementById("t"));
    expect(row?.getAttribute("aria-label")).toBe("Background command: Tail");
    expect(rowFor(document.getElementById("s"))).toBeNull();
  });
});

describe("findOutputFile", () => {
  const reply = "Command running in background with ID: b2. Output is being written to: /private/tmp/c/tasks/b2.output. You will be notified.";
  const started = (id: string, description: string, parent: string) => ({ seq: 1, type: "item/started", data: { item: { type: "backgroundTask", id, description, parentToolCallId: parent } } });
  const call = (id: string, out: string) => ({ seq: 2, type: "item/completed", data: { item: { type: "commandExecution", id, aggregatedOutput: out } } });

  it("uses the path in the starting call's reply while the task runs", () => {
    expect(findOutputFile([call("c1", reply), started("t1", "Tail", "c1")], "Tail")).toBe("/private/tmp/c/tasks/b2.output");
  });
  it("prefers the outputFile bb records when the task ends, and the latest task of that name", () => {
    const done = { seq: 9, type: "item/backgroundTask/completed", data: { item: { type: "backgroundTask", id: "t2", description: "Tail", outputFile: "/x/tasks/b3.output" } } };
    expect(findOutputFile([call("c1", reply), started("t1", "Tail", "c1"), started("t2", "Tail", "c2"), done], "Tail")).toBe("/x/tasks/b3.output");
  });
  it("finds nothing for an unknown task or a reply without a path", () => {
    expect(findOutputFile([call("c1", "done"), started("t1", "Tail", "c1")], "Tail")).toBeNull();
    expect(findOutputFile([started("t1", "Tail", "c1")], "Other")).toBeNull();
    expect(outputPathIn("Output is being written to: relative.output")).toBeNull();
  });
});

describe("markNames", () => {
  it("marks only the element showing the description", () => {
    document.body.innerHTML = `<button aria-label="Background command: Tail log"><span><span>Running background command:</span> <em>Tail log</em></span><span>2m</span></button>`;
    markNames(document);
    const marked = [...document.querySelectorAll(`[${NAME_ATTR}]`)];
    expect(marked.map(m => m.tagName + ":" + m.textContent)).toEqual(["EM:Tail log"]);
  });
});
