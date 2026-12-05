// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { canGoBack, goBack } from "./back";

describe("goBack", () => {
  afterEach(() => { document.body.innerHTML = ""; });

  it("presses bb's Go back button when it is enabled", () => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Go back");
    const click = vi.fn();
    button.addEventListener("click", click);
    document.body.append(button);
    expect(canGoBack(document)).toBe(true);
    goBack(document);
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("does nothing when bb has nowhere to go back to", () => {
    const button = document.createElement("button");
    button.setAttribute("aria-label", "Go back");
    button.disabled = true;
    const keys = vi.fn();
    document.addEventListener("keydown", keys);
    document.body.append(button);
    expect(canGoBack(document)).toBe(false);
    goBack(document);
    expect(keys).not.toHaveBeenCalled();
    document.removeEventListener("keydown", keys);
  });

  it("sends ⌘[ when the window has no Go back button", () => {
    const keys = vi.fn((e: KeyboardEvent) => `${e.metaKey}:${e.key}`);
    document.addEventListener("keydown", keys);
    goBack(document);
    expect(keys.mock.results[0]?.value).toBe("true:[");
    document.removeEventListener("keydown", keys);
  });
});
