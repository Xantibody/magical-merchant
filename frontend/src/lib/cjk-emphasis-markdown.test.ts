import { describe, expect, it } from "vitest";
import { renderMarkdownSync } from "./markdown";

describe("marks that touch Japanese brackets and stops", () => {
  // CommonMark lets no mark close after a bracket unless a space or another sign follows it, and
  // Japanese has neither there: the asterisks were read out loud
  it.each([
    ["これは**「太字」**です", "これは<strong>「太字」</strong>です"],
    ["**重要。**次の文", "<strong>重要。</strong>次の文"],
    ["*「斜体」*です", "<em>「斜体」</em>です"],
    ["前の~~「消し」~~した", "前の<s>「消し」</s>した"],
    ["これは**`y`**です", "これは<strong><code>y</code></strong>です"],
    ["**[a](https://example.com)**を", "</a></strong>を"],
    ["**（全角）**と**（二つ）**", "<strong>（全角）</strong>と<strong>（二つ）</strong>"],
  ])("draws %s without them", (source, html) => {
    expect(renderMarkdownSync(source)).toContain(html);
  });

  it.each([
    ["a**(b)**c", "a**(b)**c"],
    ["これは ** 空き ** です", "これは ** 空き ** です"],
    ["これは_「下線」_です", "これは_「下線」_です"],
    ["2 ＊ 3 * 4 * 5", "2 ＊ 3 * 4 * 5"],
  ])("leaves %s as CommonMark does", (source, html) => {
    expect(renderMarkdownSync(source)).toBe(`<p>${html}</p>\n`);
  });

  it("counts a kanji outside the BMP as one", () => {
    expect(renderMarkdownSync("𠮷**(b)**𠮷")).toBe("<p>𠮷<strong>(b)</strong>𠮷</p>\n");
  });
});
