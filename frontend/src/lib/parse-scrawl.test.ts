import { describe, it, expect } from "vitest";
import { parseScrawlEntry } from "./parse-scrawl";

describe("parseScrawlEntry", () => {
  it("parses entry with context JSON", () => {
    const raw = '- [14:30:45] hello world {"battery":82,"is_charging":false}';
    const result = parseScrawlEntry(raw);
    expect(result.time).toBe("14:30:45");
    expect(result.text).toBe("hello world");
    expect(result.context).toStrictEqual({ battery: 82, is_charging: false });
  });

  it("parses entry without context (old format)", () => {
    const raw = "- [14:30:45] hello world";
    const result = parseScrawlEntry(raw);
    expect(result.time).toBe("14:30:45");
    expect(result.text).toBe("hello world");
    expect(result.context).toBeNull();
  });

  it("handles text containing braces", () => {
    const raw = '- [14:30:45] code {foo} {"battery":50}';
    const result = parseScrawlEntry(raw);
    expect(result.time).toBe("14:30:45");
    expect(result.text).toBe("code {foo}");
    expect(result.context).toStrictEqual({ battery: 50 });
  });

  it("normalizes empty object {} to null", () => {
    const raw = "- [14:30:45] text {}";
    const result = parseScrawlEntry(raw);
    expect(result.time).toBe("14:30:45");
    expect(result.text).toBe("text");
    expect(result.context).toBeNull();
  });

  it("treats invalid JSON as part of text", () => {
    const raw = "- [14:30:45] text {invalid";
    const result = parseScrawlEntry(raw);
    expect(result.time).toBe("14:30:45");
    expect(result.text).toBe("text {invalid");
    expect(result.context).toBeNull();
  });

  it("returns raw text for non-matching format", () => {
    const raw = "just some text";
    const result = parseScrawlEntry(raw);
    expect(result.time).toBe("");
    expect(result.text).toBe("just some text");
    expect(result.context).toBeNull();
  });
});
