import { describe, it, expect } from "vitest";
import { splitSnippet } from "./snippet-highlight";

describe("splitSnippet", () => {
  it("splits the snippet around the match", () => {
    expect(splitSnippet("short needle here", 6, 6)).toStrictEqual({
      before: "short ",
      match: "needle",
      after: " here",
    });
  });

  // core's positions come in characters. Cutting by bytes or UTF-16 code units
  // drifts on emoji and surrogate pairs
  it("counts characters, not UTF-16 code units", () => {
    expect(splitSnippet("😀😀リトライ後", 2, 4)).toStrictEqual({
      before: "😀😀",
      match: "リトライ",
      after: "後",
    });
  });

  it("returns null when there is no match position", () => {
    expect(splitSnippet("本文だけ", null, null)).toBeNull();
    expect(splitSnippet("本文だけ")).toBeNull();
  });

  // An old core mixed with a new UI does not crash. Out of range is simply not painted
  // Core joins an excerpt's lines with a space, so a line's own mark ends up among its words
  it("leaves out the marks that made a heading or a checklist item", () => {
    const parts = splitSnippet("…## Plan - [ ] finish the flyout - [x] measure ## Notes", 26, 6);
    expect(parts).toStrictEqual({
      before: "…Plan finish the ",
      match: "flyout",
      after: " measure Notes",
    });
  });

  // The rows read "```mermaid flowchart LR" and "**…**"
  it("leaves out a fence with its language, an empty line's tag and the marks around words", () => {
    const parts = splitSnippet("…図 ```mermaid flowchart LR``` <br /> **同期** の `log`", 14, 9);
    expect(parts).toStrictEqual({ before: "…図 ", match: "flowchart", after: " LR 同期 の log" });
  });

  it("keeps a dash, a number and a tag, which may be what was written", () => {
    const parts = splitSnippet("8/1 - 8/3 #plan 1. go", 16, 2);
    expect(parts).toStrictEqual({ before: "8/1 - 8/3 #plan ", match: "1.", after: " go" });
  });

  it("returns null when the position runs past the snippet", () => {
    expect(splitSnippet("短い", 10, 4)).toBeNull();
  });
});
