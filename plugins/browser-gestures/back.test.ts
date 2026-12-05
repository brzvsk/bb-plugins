// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { canGo, go } from "./back";

describe("goBack", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("presses bb's Go back button when it is enabled", () => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Go back");
    const click = vi.fn();
    button.addEventListener("click", click);
    document.body.append(button);
    expect(canGo(document, "back")).toBe(true);
    go(document, "back");
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("does nothing when bb has nowhere to go back to", () => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Go back");
    button.disabled = true;
    const keys = vi.fn();
    document.addEventListener("keydown", keys);
    document.body.append(button);
    expect(canGo(document, "back")).toBe(false);
    go(document, "back");
    expect(keys).not.toHaveBeenCalled();
    document.removeEventListener("keydown", keys);
  });

  it("sends ⌘[ when the window has no Go back button", () => {
    const keys = vi.fn((e: KeyboardEvent) => `${e.metaKey}:${e.key}`);
    document.addEventListener("keydown", keys);
    go(document, "back");
    expect(keys.mock.results[0]?.value).toBe("true:[");
    document.removeEventListener("keydown", keys);
  });

  it("goes forward through Go forward, or with ⌘] when that button is missing", () => {
    const keys = vi.fn((e: KeyboardEvent) => `${e.metaKey}:${e.key}`);
    document.addEventListener("keydown", keys);
    go(document, "forward");
    expect(keys.mock.results[0]?.value).toBe("true:]");
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Go forward");
    const click = vi.fn();
    button.addEventListener("click", click);
    document.body.append(button);
    go(document, "forward");
    expect(click).toHaveBeenCalledTimes(1);
    expect(keys).toHaveBeenCalledTimes(1);
    document.removeEventListener("keydown", keys);
  });

  it("treats aria-disabled as nowhere to go, as bb marks Go forward at the end of history", () => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Go forward");
    button.setAttribute("aria-disabled", "true");
    const click = vi.fn();
    button.addEventListener("click", click);
    document.body.append(button);
    expect(canGo(document, "forward")).toBe(false);
    go(document, "forward");
    expect(click).not.toHaveBeenCalled();
  });
});
