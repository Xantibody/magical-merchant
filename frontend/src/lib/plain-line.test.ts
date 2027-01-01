import { describe, expect, it } from "vitest";
import { plainLine, titleLine } from "./plain-line";

describe("plainLine", () => {
  it.each([
    ["**太字** と `code` と ~~消し~~", "太字 と code と 消し"],
    ["[資料](https://example.com/a) を読む", "資料 を読む"],
    ["- [ ] 買う", "買う"],
    ["- 項目", "項目"],
    ["> 引用", "引用"],
    [String.raw`a\_b \[c\]`, "a_b [c]"],
  ])("reads %s as the words it shows", (line, words) => {
    expect(plainLine(line)).toBe(words);
  });

  it.each(["1. go", "src/**/*.ts", "8/1 - 8/3 #plan", "[[20260810_090000]] を見る", "2 * 3 * 4"])(
    "keeps %s, which may be what was written",
    (line) => {
      expect(plainLine(line)).toBe(line);
    },
  );
});

describe("titleLine", () => {
  it("takes the first line that is not empty", () => {
    expect(titleLine("\n<br />\n\n見出し\n本文")).toBe("見出し");
  });

  // The row of such a Note read "```rust"
  it("goes past the fence of a Note that starts with code", () => {
    expect(titleLine("```rust\nfn main() {\n}\n```")).toBe("fn main() {");
  });

  it("leaves the marks in a line of code, which are not Markdown's", () => {
    expect(titleLine("```sh\necho `date` **\n```")).toBe("echo `date` **");
  });

  it("has nothing for a fence with nothing in it", () => {
    expect(titleLine("```\n```")).toBe("");
  });

  // The field it is typed in is the one place that shows them
  it("reads a heading without its marks either", () => {
    expect(titleLine("# `a` と **b**\n本文")).toBe("a と b");
  });
});
