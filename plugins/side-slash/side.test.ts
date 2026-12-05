import { describe, expect, it } from "vitest";
import { sideCommand } from "./side";

describe("sideCommand", () => {
  it("takes `/side` with or without text, and nothing else", () => {
    expect(sideCommand("/side what does this flag do?")).toBe("what does this flag do?");
    expect(sideCommand("/side")).toBe("");
    expect(sideCommand("  /side\n  two\nlines ")).toBe("two\nlines");
    expect(sideCommand("/sidebar")).toBeNull();
    expect(sideCommand("please /side this")).toBeNull();
    expect(sideCommand("/goal ship it")).toBeNull();
  });
});
