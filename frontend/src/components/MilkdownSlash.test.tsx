import "../index.css";
import { cleanup, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { setLocale } from "../lib/i18n";
import { mountEditor } from "../test/editor";

const options = (): (string | null)[] =>
  screen.queryAllByRole("option").map((option) => option.textContent);

describe("A `/` typed at the start of a line", () => {
  afterEach(() => {
    cleanup();
    setLocale("ja");
  });

  it("lists what the line could become, a table first", async () => {
    await mountEditor();
    await userEvent.keyboard("/");

    await expect.poll(() => options()[0]).toBe("表 table");
    expect(options()).toStrictEqual([
      "表 table",
      "コードブロック code",
      "図 diagram",
      "チェックリスト checklist",
      "箇条書き bullet",
      "番号付きリスト number",
      "見出し heading",
      "小見出し subheading",
      "引用 quote",
      "区切り線 divider",
    ]);
  });

  // The word beside a name is the one to type, and each letter of it leaves fewer rows
  it("narrows with every letter that follows", async () => {
    await mountEditor();
    await userEvent.keyboard("/c");
    await expect.poll(options).toStrictEqual(["コードブロック code", "チェックリスト checklist"]);
    await userEvent.keyboard("h");

    await expect.poll(options).toStrictEqual(["チェックリスト checklist"]);
  });

  // The line goes on to the right while the `/` stays where it is, and so do the rows
  it("hangs the rows from the `/`, and keeps them there", async () => {
    const h = await mountEditor();
    await userEvent.keyboard("/");
    await expect.poll(options).toHaveLength(10);
    const at = h.view.coordsAtPos(1);
    const list = screen.getByRole("listbox");
    const { left, top } = list.getBoundingClientRect();
    expect(Math.abs(left - at.left)).toBeLessThan(16);
    expect(top).toBeGreaterThanOrEqual(at.bottom);
    await userEvent.keyboard("che");
    await expect.poll(options).toHaveLength(1);

    expect(list.getBoundingClientRect().left).toBe(left);
  });

  it("says no other word where the name is the one to type", async () => {
    setLocale("en");
    await mountEditor();
    await userEvent.keyboard("/");

    await expect
      .poll(options)
      .toStrictEqual([
        "Table",
        "Code block",
        "Diagram",
        "Checklist",
        "Bulleted list",
        "Numbered list",
        "Heading",
        "Subheading",
        "Quote",
        "Divider",
      ]);
  });

  it.each([
    ["code", "コードブロック", /^```\nx\n```\n$/u],
    ["mermaid", "図", /^```mermaid\nx\n```\n$/u],
    ["todo", "チェックリスト", /^[*-] \[ \] x\n$/u],
    ["bullet", "箇条書き", /^[*-] x\n$/u],
    ["number", "番号付きリスト", /^1\. x\n$/u],
    ["h2", "見出し", /^## x\n$/u],
    ["h3", "小見出し", /^### x\n$/u],
    ["quote", "引用", /^> x\n$/u],
    ["hr", "区切り線", /^(?:\*{3}|-{3})\n\nx\n$/u],
  ])("makes what `/%s` finds, and the caret is in it", async (word, label, saved) => {
    const h = await mountEditor();
    await userEvent.keyboard(`/${word}`);
    await expect.poll(() => options()[0]).toMatch(new RegExp(`^${label}`, "u"));
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("x");

    expect(h.markdown()).toMatch(saved);
    expect(options()).toStrictEqual([]);
  });

  // What it is called on the screen is one language's word, and the hand may know the other's. With
  // the IME off a Japanese word is typed in the letters the IME would have taken
  it.each([
    ["ja", "bulleted", "箇条書き bullet"],
    ["ja", "divider", "区切り線 divider"],
    ["ja", "ｔａｂｌｅ", "表 table"],
    ["ja", "hyou", "表 table"],
    ["ja", "komidasi", "小見出し subheading"],
    ["ja", "komidashi", "小見出し subheading"],
    ["en", "表", "Table"],
    ["en", "ひょう", "Table"],
    ["en", "tyekku", "Checklist"],
  ] as const)("finds a shape by its name in either language: %s, /%s", async (now, word, row) => {
    setLocale(now);
    const h = await mountEditor();
    h.view.dispatch(h.view.state.tr.insertText(`/${word}`));

    await expect.poll(options).toStrictEqual([row]);
  });

  it("makes a table, the caret in its first heading", async () => {
    const h = await mountEditor();
    await userEvent.keyboard("/table{Enter}x");

    expect(h.container.querySelector("th")?.textContent).toBe("x");
    expect(h.container.querySelectorAll("tr")).toHaveLength(3);
    expect(options()).toStrictEqual([]);
  });

  // What a Japanese keyboard gives while the IME is on, and what the word is while it converts
  it.each(["／ひょう", "／表"])("takes %s for a table too", async (typed) => {
    const h = await mountEditor();
    h.view.dispatch(h.view.state.tr.insertText(typed));

    await expect.poll(options).toStrictEqual(["表 table"]);
  });

  it("chooses with the arrows, and a press on a row chooses it too", async () => {
    const h = await mountEditor();
    await userEvent.keyboard("/");
    await expect.poll(() => options().length).toBeGreaterThan(1);
    await userEvent.keyboard("{ArrowDown}{Enter}a");
    expect(h.markdown()).toBe("```\na\n```\n");

    cleanup();
    const again = await mountEditor();
    await userEvent.keyboard("/");
    await userEvent.click(await screen.findByRole("option", { name: /^引用/u }));
    await userEvent.keyboard("a");
    expect(again.markdown()).toBe("> a\n");
  });

  it.each(["text /", "/tmp", "/2", "/ a"])("lists nothing for %s", async (typed) => {
    const h = await mountEditor();
    await userEvent.keyboard(typed);

    expect(h.view.state.doc.child(0).textContent).toBe(typed);
    expect(options()).toStrictEqual([]);
  });

  it("does not come back after an Escape until another `/` is typed", async () => {
    const h = await mountEditor();
    await userEvent.keyboard("/");
    await expect.poll(() => options().length).toBeGreaterThan(0);
    await userEvent.keyboard("{Escape}t");

    expect(options()).toStrictEqual([]);
    expect(h.view.state.doc.child(0).textContent).toBe("/t");

    await userEvent.keyboard("{Backspace}{Backspace}/");
    await expect.poll(() => options().length).toBeGreaterThan(0);
  });

  it("offers only what fits where the line stands", async () => {
    await mountEditor();
    await userEvent.keyboard("- /");
    await expect.poll(() => options().length).toBeGreaterThan(0);

    expect(options()).toStrictEqual([
      "コードブロック code",
      "図 diagram",
      "チェックリスト checklist",
      "箇条書き bullet",
      "番号付きリスト number",
    ]);
  });

  it("puts the word back with one undo, and the line stays as it was", async () => {
    const h = await mountEditor();
    await userEvent.keyboard("/quote{Enter}");
    expect(h.container.querySelector("blockquote")).not.toBeNull();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");

    expect(h.container.querySelector("blockquote")).toBeNull();
  });
});
