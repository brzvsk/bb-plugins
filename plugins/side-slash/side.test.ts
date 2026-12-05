// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { draftText, sideCommand } from "./side";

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

describe("draftText", () => {
  it("reads a /side pill picked from the menu as /side, followed by typed text", () => {
    const editor = document.createElement("div");
    editor.innerHTML = '<p><img class="ProseMirror-separator"><span class="react-renderer node-mention" contenteditable="false"><span data-prompt-mention-serialized-text="/side">side</span></span> why is CI red?</p>';
    expect(sideCommand(draftText(editor))).toBe("why is CI red?");
    editor.innerHTML = '<p><span class="node-mention"><span data-prompt-mention-serialized-text="/goal">goal</span></span> ship</p>';
    expect(sideCommand(draftText(editor))).toBeNull();
  });
});
