import "../index.css";
import { render, cleanup, fireEvent, screen, within } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { editorViewCtx, parserCtx, serializerCtx } from "@milkdown/kit/core";
import type { Editor } from "@milkdown/kit/core";
import { undo } from "@milkdown/kit/prose/history";
import { TextSelection } from "@milkdown/kit/prose/state";
import { createSignal, Show } from "solid-js";
import MarkdownToolbar from "./MarkdownToolbar";
import MilkdownEditor from "./MilkdownEditor";
import TableSheet from "./TableSheet";

const TABLE = "| H1 | H2 |\n| --- | --- |\n| a | b |";
async function mount(source: string) {
  let editor: Editor | undefined;
  const changes: string[] = [];
  // As the writing screen puts them together: the body, its bar, and what the bar calls up
  const [writing, setWriting] = createSignal<Editor>();
  const [asking, setAsking] = createSignal(false);
  const { container } = render(() => (
    <>
      <MilkdownEditor
        defaultValue={source}
        onChange={(text) => changes.push(text)}
        onEditorReady={(value) => {
          editor = value;
          setWriting(value);
        }}
        glyphs={() =>
          new Map([["star", "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E"]])
        }
        noteLinks={() => [{ id: "20260920_120000", title: "Linked note" }]}
      />
      <MarkdownToolbar editor={writing()} onDone={() => {}} onTable={() => setAsking(true)} />
      <Show when={asking() && writing()}>
        {(created) => <TableSheet editor={created()} onClose={() => setAsking(false)} />}
      </Show>
    </>
  ));
  await expect.poll(() => editor, { timeout: 10_000 }).toBeDefined();
  const created = editor;
  if (!created) {
    throw new Error("Editor did not mount");
  }
  const view = created.action((ctx) => ctx.get(editorViewCtx));
  const select = (text: string, end = false) => {
    let pos = -1;
    view.state.doc.descendants((node, at) => {
      if (node.isText && node.text === text) {
        pos = at + (end ? text.length : 0);
      }
    });
    expect(pos).toBeGreaterThan(-1);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
    view.focus();
  };
  const roundtrip = () =>
    created.action((ctx) => {
      const doc = ctx.get(parserCtx)(ctx.get(serializerCtx)(view.state.doc));
      if (!doc) {
        throw new Error("Markdown did not parse");
      }
      return doc;
    });
  const markdown = () => created.action((ctx) => ctx.get(serializerCtx)(view.state.doc));
  return { container, view, select, changes, roundtrip, markdown };
}

async function tableAction(label: string) {
  await userEvent.click(screen.getByRole("button", { name: "表", exact: true }));
  await userEvent.click(screen.getByRole("button", { name: label, exact: true }));
}

describe("Note table editing and inline decorations", () => {
  afterEach(cleanup);

  it("marks the row and the column the sheet would act on, only while it is up", async () => {
    const h = await mount(`${TABLE}\n| c | d |\n| e | f |\n\nAfter the table`);
    h.select("d");
    const before = h.view.state.doc;
    const { selection } = h.view.state;
    await userEvent.click(screen.getByRole("button", { name: "表", exact: true }));
    await expect.poll(() => h.container.querySelectorAll(".table-target").length).toBe(5);
    expect(h.view.state.selection.eq(selection)).toBe(true);
    expect(h.view.state.doc.eq(before)).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => h.container.querySelectorAll(".table-target").length).toBe(0);
    // Outside the table the bar puts one in instead
    h.select("After the table");
    await expect.poll(() => screen.queryByRole("button", { name: "表", exact: true })).toBeNull();
    expect(screen.getByRole("button", { name: "表を挿入", exact: true })).toBeEnabled();
  });

  // A room kept beside it for a button moved the table off the text's edge, and only while writing
  it("starts a table at the edge the text starts from", async () => {
    const h = await mount(`Before the table\n\n${TABLE}`);
    const text = h.container.querySelector(".ProseMirror > p") as HTMLElement;
    const table = screen.getByRole("table");

    expect(table.getBoundingClientRect().left).toBeCloseTo(text.getBoundingClientRect().left, 0);
  });

  it.each([
    ["上に行を追加", ["H1", "a", "", "c", "e"]],
    ["下に行を追加", ["H1", "a", "c", "", "e"]],
  ])("%s preserves the surrounding rows when inserting in the middle", async (label, expected) => {
    const h = await mount(`${TABLE}\n| c | d |\n| e | f |`);
    h.select("c");
    await tableAction(label);
    const table = h.roundtrip().child(0);
    expect(
      Array.from({ length: table.childCount }, (_, row) => table.child(row).child(0).textContent),
    ).toStrictEqual(expected);
  });

  // A phone with its keyboard up leaves about this much of the window
  it("fits what a table can be asked into what the keyboard leaves", async () => {
    await page.viewport(390, 320);
    try {
      const h = await mount(`${TABLE}\n| c | d |\n| e | f |`);
      h.select("d");
      await userEvent.click(screen.getByRole("button", { name: "表", exact: true }));
      const sheet = screen.getByRole("dialog", { name: "表" });
      await expect.poll(() => sheet.getBoundingClientRect().bottom).toBeLessThanOrEqual(320);
      expect(sheet.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
      expect(sheet.getBoundingClientRect().right).toBeLessThanOrEqual(390);
      // The page gives up as much, so the row asked about is over the sheet, not behind it
      expect(document.body.style.getPropertyValue("--foot-taken")).toBe(`${sheet.offsetHeight}px`);
      await userEvent.click(screen.getByRole("button", { name: "表を削除", exact: true }));
      expect(h.container.querySelectorAll("table")).toHaveLength(0);
      expect(document.body.style.getPropertyValue("--foot-taken")).toBe("");
      // The history still brings it back
      undo(h.view.state, h.view.dispatch);
      expect(h.roundtrip().child(0).child(1).child(0).textContent).toBe("a");
    } finally {
      await page.viewport(1280, 720);
    }
  });

  // WKWebView delivers the Enter that confirms a conversion as a plain keydown with keyCode 229
  // and key "Enter". ProseMirror's keymap reads only the key, so it would split the paragraph
  it("leaves the Enter that confirms an IME conversion to the IME", async () => {
    const h = await mount("first line");
    h.select("first line");
    const before = h.view.state.doc;

    fireEvent.keyDown(h.view.dom, { key: "Enter", keyCode: 229 });

    expect(h.view.state.doc.eq(before)).toBe(true);

    // The next Enter is the writer's
    fireEvent.keyDown(h.view.dom, { key: "Enter", keyCode: 13 });

    expect(h.view.state.doc.childCount).toBe(2);
  });

  // WebKit answers a composition starting in an empty paragraph with a <br> of its own. It is no
  // line break the writer asked for: read as one, it adds a line under the unconfirmed letter
  it("does not read the browser's own <br> in the live editor as a line break", async () => {
    const h = await mount("first\n\n<br />\n\nlast");
    const empty = h.view.dom.children[1] as HTMLElement;

    fireEvent.compositionStart(h.view.dom);
    empty.prepend(document.createElement("br"), "k");

    await expect.poll(() => h.view.state.doc.child(1).textContent).toBe("k");

    fireEvent.compositionEnd(h.view.dom);
    expect(h.view.state.doc.child(1).childCount).toBe(1);
  });

  // Under white-space: normal the browser keeps a run of typed spaces visible by turning every
  // other one into U+00A0, and ProseMirror reads that DOM back into the document and the file
  it("keeps typed spaces as plain spaces in the saved Markdown", async () => {
    const h = await mount("first");
    h.select("first", true);

    await userEvent.keyboard("a   b");

    await expect.poll(() => h.changes.at(-1)).toContain("firsta");
    expect(h.markdown()).not.toContain("\u00A0");
    expect(h.view.state.doc.textContent).toBe("firsta   b");
  });

  it("still reads a pasted <br> as a line break", async () => {
    const h = await mount("first");
    h.select("first", true);

    h.view.pasteHTML("<p>a<br>b</p>");

    expect(h.view.state.doc.textContent).toContain("a\nb");
  });

  // During a composition on WebKit a paragraph ends in the IME's widget, so ProseMirror adds its
  // separator image. Under the reset's img { display: block } it pushes the break down a line
  it("keeps a paragraph one line high while it ends in the IME's widget", async () => {
    const h = await mount("j");
    const paragraph = h.view.dom.querySelector("p") as HTMLElement;
    const oneLine = paragraph.getBoundingClientRect().height;

    paragraph.innerHTML =
      'j<span contenteditable="false"></span>' +
      '<img class="ProseMirror-separator" alt=""><br class="ProseMirror-trailingBreak">';

    expect(paragraph.getBoundingClientRect().height).toBe(oneLine);
  });

  it("does not mutate a table while IME composition is active", async () => {
    const h = await mount(TABLE);
    h.select("b");
    const before = h.view.state.doc;
    fireEvent.compositionStart(h.view.dom);
    await tableAction("下に行を追加");
    expect(h.view.state.doc.eq(before)).toBe(true);
    fireEvent.keyDown(h.view.dom, { key: "Tab", isComposing: true, keyCode: 229 });
    expect(h.view.state.doc.eq(before)).toBe(true);
    fireEvent.compositionEnd(h.view.dom);
  });

  it("cell text can be typed and serialized", async () => {
    const h = await mount(TABLE);
    h.select("a", true);
    await userEvent.keyboard("X");
    expect(h.view.state.selection.$from.parent.textContent).toBe("aX");
    await expect.poll(() => h.changes.at(-1)).toContain("aX");
    expect(h.roundtrip().child(0).child(1).child(0).textContent).toBe("aX");
  });

  it("tab and Shift-Tab move between cells", async () => {
    const h = await mount(TABLE);
    h.select("a");
    await userEvent.keyboard("{Tab}");
    expect(h.view.state.selection.$from.parent.textContent).toBe("b");
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    expect(h.view.state.selection.$from.parent.textContent).toBe("a");
  });

  it("tab at the last cell adds a row", async () => {
    const h = await mount(TABLE);
    h.select("b", true);
    await userEvent.keyboard("{Tab}");
    expect(h.view.state.selection.$from.parent.textContent).toBe("");
    expect(h.view.state.doc.child(0).childCount).toBe(3);
  });

  it("adds and deletes rows and columns while keeping Markdown valid", async () => {
    const h = await mount(TABLE);
    h.select("a");
    await tableAction("下に行を追加");
    expect(h.view.state.doc.child(0).childCount).toBe(3);
    await tableAction("右に列を追加");
    expect(h.view.state.doc.child(0).child(0).childCount).toBe(3);
    await tableAction("列を削除");
    expect(h.view.state.doc.child(0).child(0).childCount).toBe(2);
    await tableAction("行を削除");
    expect(h.view.state.doc.child(0).childCount).toBe(2);
    expect(h.roundtrip().child(0).toJSON()).toStrictEqual(h.view.state.doc.child(0).toJSON());
  });

  it("protects the header and only body row, and keeps column alignment on Tab", async () => {
    const h = await mount(TABLE);
    h.select("H1");
    await userEvent.click(screen.getByRole("button", { name: "表", exact: true }));
    expect(screen.getByRole("button", { name: "上に行を追加" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "行を削除" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "中央揃え" }));
    h.select("b");
    await userEvent.keyboard("{Tab}");
    expect(h.view.state.doc.child(0).child(2).child(0).attrs.alignment).toBe("center");
    await tableAction("元に戻す");
    expect(h.view.state.doc.child(0).childCount).toBe(2);
    expect(h.view.state.doc.child(0).child(0).child(0).attrs.alignment).toBe("center");
  });

  // The heading keeps a column's alignment, so asked from any other cell it changed nothing
  it("aligns the whole column from any of its cells, and says how it stands", async () => {
    const h = await mount(TABLE);
    h.select("b");
    await tableAction("右揃え");
    const table = h.roundtrip().child(0);
    expect([0, 1].map((row) => table.child(row).child(1).attrs.alignment)).toStrictEqual([
      "right",
      "right",
    ]);
    expect(table.child(1).child(0).attrs.alignment).not.toBe("right");

    await userEvent.click(screen.getByRole("button", { name: "表", exact: true }));
    expect(screen.getByRole("button", { name: "右揃え" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "左揃え" })).toHaveAttribute("aria-pressed", "false");
  });

  it("puts the sheet away with Escape, and the body keeps the caret where it was", async () => {
    const h = await mount(TABLE);
    h.select("a");
    const { selection } = h.view.state;
    await userEvent.click(screen.getByRole("button", { name: "表", exact: true }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog", { name: "表" })).toBeNull();
    expect(h.view.hasFocus()).toBe(true);
    expect(h.view.state.selection.eq(selection)).toBe(true);
  });

  it.each(["intro\n\n```text\n[[20260920_120000]]\n```", "intro `[[20260920_120000]]` tail"])(
    "keeps code links literal: %s",
    async (source) => {
      const h = await mount(source);
      expect(h.container.querySelector(".note-link-chip")).toBeNull();
      h.select("[[20260920_120000]]");
      h.view.dispatch(
        h.view.state.tr.setSelection(
          TextSelection.create(h.view.state.doc, h.view.state.selection.from + 2),
        ),
      );
      expect(screen.queryByRole("listbox", { name: "記録へのリンク" })).toBeNull();
    },
  );

  it("lists what a `[[` could be at its line, and writes the one chosen", async () => {
    const h = await mount("first");
    h.select("first", true);
    await userEvent.keyboard(" [[[[");
    const rows = await screen.findByRole("listbox", { name: "記録へのリンク" });
    expect(screen.getByRole("option", { name: "Linked note" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    const text = h.container.querySelector(".ProseMirror > p") as HTMLElement;
    expect(rows.getBoundingClientRect().left).toBeCloseTo(text.getBoundingClientRect().left, 0);

    await userEvent.keyboard("{Enter}");

    expect(h.markdown()).toBe("first [[20260920_120000]]\n");
    expect(screen.queryByRole("listbox", { name: "記録へのリンク" })).toBeNull();
  });

  it("gives Escape to the rows first, and the page never hears of it", async () => {
    const heard: string[] = [];
    const hear = (event: KeyboardEvent): void => {
      heard.push(event.key);
    };
    globalThis.addEventListener("keydown", hear);
    const h = await mount("first");
    h.select("first", true);
    await userEvent.keyboard(" [[[[");
    await screen.findByRole("listbox", { name: "記録へのリンク" });

    await userEvent.keyboard("{Escape}");

    globalThis.removeEventListener("keydown", hear);
    expect(screen.queryByRole("listbox", { name: "記録へのリンク" })).toBeNull();
    expect(heard).not.toContain("Escape");
  });

  // Nor of the one that only puts the language of a code block back
  it("puts a code block's language back on Escape, and stays in the writing", async () => {
    const heard: string[] = [];
    const hear = (event: KeyboardEvent): void => {
      heard.push(event.key);
    };
    globalThis.addEventListener("keydown", hear);
    const h = await mount("```rust\nfn main() {}\n```");
    const language = screen.getByLabelText<HTMLInputElement>("言語");
    await userEvent.fill(language, "go");

    await userEvent.keyboard("{Escape}");

    globalThis.removeEventListener("keydown", hear);
    expect(language.value).toBe("rust");
    expect(h.markdown()).toContain("```rust");
    expect(heard).not.toContain("Escape");
  });

  // A note link is not Markdown, so the serializer would escape it as text: `\\[\\[20260920\\_120000]]`
  // reads back the same, but the backlink search looks for the raw `[[ID`
  it.each([
    ["prev: [[20260920_120000]]", "prev: [[20260920_120000]]\n"],
    ["see [[20260920_120000|the old one]] here", "see [[20260920_120000|the old one]] here\n"],
    ["[x] and [[20260920_120000]] and a_b_", "\\[x] and [[20260920_120000]] and a_b\\_\n"],
  ])("writes a note link back unescaped: %s", async (source, expected) => {
    const h = await mount(source);
    expect(h.markdown()).toBe(expected);
  });

  it("each repeated glyph follows its own position after preceding deletion", async () => {
    const h = await mount("prefix :star: middle :star: tail");
    h.view.dispatch(h.view.state.tr.delete(1, 4));
    const images = h.container.querySelectorAll("img.glyph");
    expect(images).toHaveLength(2);
    fireEvent.mouseDown(images[1]);
    expect(h.view.state.selection.from).toBe(20);
  });

  it("the hidden table input rule creates a table", async () => {
    const h = await mount("");
    h.view.focus();
    await userEvent.keyboard("|2x2| ");
    expect(h.container.querySelectorAll("table")).toHaveLength(1);
  });

  it("shift-Enter in a cell survives serialization and reopening", async () => {
    const h = await mount(TABLE);
    h.select("a", true);
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}Z");
    expect(h.roundtrip().child(0).childCount).toBe(h.view.state.doc.child(0).childCount);
    expect(h.roundtrip().child(0).child(1).child(0).textContent).toBe("aZ");
    expect(h.roundtrip().child(0).toJSON()).toStrictEqual(h.view.state.doc.child(0).toJSON());
  });

  it("enter exits the table without losing cell text", async () => {
    const h = await mount(TABLE);
    h.select("a", true);
    await userEvent.keyboard("{Enter}Z");
    expect(h.view.state.selection.$from.depth).toBe(1);
    expect(h.view.state.doc.child(0).child(1).child(0).textContent).toBe("a");
    expect(h.roundtrip().textContent).toContain("Z");
  });

  it("pasted Markdown tables become editable cells", async () => {
    const h = await mount("");
    h.view.focus();
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", TABLE);
    h.view.dom.dispatchEvent(
      new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
    );
    expect(h.container.querySelectorAll("table")).toHaveLength(1);
    h.select("a", true);
    await userEvent.keyboard("X");
    const doc = h.roundtrip();
    const tables = Array.from({ length: doc.childCount }, (_, index) => doc.child(index)).filter(
      (node) => node.type.name === "table",
    );
    expect(tables.map((node) => node.child(1).child(0).textContent)).toStrictEqual(["aX"]);
  });

  it("literal pipes in cells survive reopening", async () => {
    const h = await mount(TABLE);
    h.select("a", true);
    await userEvent.keyboard("|X");
    expect(h.roundtrip().child(0).child(1).child(0).textContent).toBe("a|X");
    expect(h.roundtrip().child(0).child(1).childCount).toBe(2);
  });

  it("fenced code does not become a glyph", async () => {
    const h = await mount("intro\n\n```text\n:star:\n```");
    expect(h.container.querySelector("pre img.glyph")).toBeNull();
  });

  it("clicking a glyph after preceding text was inserted uses its current position", async () => {
    const h = await mount("prefix :star: tail");
    h.view.dispatch(h.view.state.tr.insertText("0123456789", 1));
    fireEvent.mouseDown(screen.getByAltText(":star:"));
    expect(h.view.state.selection.from).toBe(19);
  });
});

describe("Note list input rules", () => {
  afterEach(cleanup);

  it.each(["- ", "1. "])("backspace right after %s gives the typed marker back", async (marker) => {
    const h = await mount("");
    h.view.focus();
    await userEvent.keyboard(marker);
    expect(h.container.querySelectorAll("li")).toHaveLength(1);
    await userEvent.keyboard("{Backspace}");
    expect(h.container.querySelectorAll("li")).toHaveLength(0);
    expect(h.view.state.doc.childCount).toBe(1);
    expect(h.view.state.doc.child(0).type.name).toBe("paragraph");
    expect(h.view.state.doc.child(0).textContent).toBe(marker);
  });

  it("keeps an empty paragraph after a list the input rule made", async () => {
    const h = await mount("");
    h.view.focus();
    await userEvent.keyboard("- ");
    const last = h.view.state.doc.lastChild;
    expect(last?.type.name).toBe("paragraph");
    expect(last?.content.size).toBe(0);
  });

  it("a Backspace after typing into the item no longer undoes the rule", async () => {
    const h = await mount("");
    h.view.focus();
    await userEvent.keyboard("- a{Backspace}");
    expect(h.container.querySelectorAll("li")).toHaveLength(1);
  });

  // A blank line under a list used to make `- ` start a list of its own, whose first item
  // Tab could not indent under the item above
  it("continues the list above when `- ` follows a blank line under it", async () => {
    const h = await mount("- a");
    h.select("a", true);
    await userEvent.keyboard("{Enter}{Enter}{Enter}- b");

    const list = h.view.state.doc.child(0);
    expect(list.type.name).toBe("bullet_list");
    expect(list.childCount).toBe(2);

    await userEvent.keyboard("{Tab}");
    expect(h.container.querySelectorAll("li li")).toHaveLength(1);
  });

  it("gives `- ` and the blank line back with a Backspace right after joining", async () => {
    const h = await mount("- a");
    h.select("a", true);
    await userEvent.keyboard("{Enter}{Enter}{Enter}- {Backspace}");

    expect(h.view.state.doc.child(0).childCount).toBe(1);
    expect(h.view.state.doc.child(1).content.size).toBe(0);
    expect(h.view.state.doc.child(2).textContent).toBe("- ");
  });

  it("starts a list of its own when a written paragraph stands between", async () => {
    const h = await mount("- a\n\nbetween\n\nlast");
    h.select("last", true);
    await userEvent.keyboard("{Enter}- b");

    expect(h.view.state.doc.child(0).childCount).toBe(1);
    expect(h.view.state.doc.child(1).textContent).toBe("between");
    expect(h.view.state.doc.child(3).type.name).toBe("bullet_list");
  });
});

describe("Note heading keys", () => {
  afterEach(cleanup);

  // Markdown says the number of `#` is the level. Milkdown added it to the level already there
  it.each([
    ["# ", 1],
    ["## ", 2],
  ])("makes `%s` at the start of a heading that level", async (marker, level) => {
    const h = await mount("### Title");
    h.select("Title");
    await userEvent.keyboard(marker);

    expect(h.view.state.doc.child(0).type.name).toBe("heading");
    expect(h.view.state.doc.child(0).attrs.level).toBe(level);
    expect(h.view.state.doc.child(0).textContent).toBe("Title");
  });

  // A finger has no key for them, and the phone's own menu over the selection has only copy and cut
  it("puts what the selected words can be made first on the bar, only while there are some", async () => {
    const h = await mount("a word here");
    const bar = screen.getByRole("toolbar", { name: "書式" });
    const names = () =>
      within(bar)
        .getAllByRole("button")
        .slice(1, 3)
        .map((button) => button.getAttribute("aria-label"));
    expect(names()).toStrictEqual(["箇条書き", "番号付きリスト"]);

    h.view.focus();
    h.view.dispatch(h.view.state.tr.setSelection(TextSelection.create(h.view.state.doc, 3, 7)));
    await expect.poll(names).toStrictEqual(["太字", "斜体"]);
    await userEvent.click(within(bar).getByRole("button", { name: "太字" }));
    expect(h.markdown()).toBe("a **word** here\n");
    await expect
      .poll(() => within(bar).getByRole("button", { name: "太字" }).getAttribute("aria-pressed"))
      .toBe("true");

    h.view.dispatch(h.view.state.tr.setSelection(TextSelection.create(h.view.state.doc, 1)));
    await expect.poll(names).toStrictEqual(["箇条書き", "番号付きリスト"]);
  });

  // Milkdown stepped the level down one per press, so an H3 took four to reach the line above
  it("turns a heading into a paragraph with one Backspace at its start", async () => {
    const h = await mount("first\n\n### Title");
    h.select("Title");
    await userEvent.keyboard("{Backspace}");

    expect(h.view.state.doc.child(1).type.name).toBe("paragraph");
    expect(h.view.state.doc.child(1).textContent).toBe("Title");

    await userEvent.keyboard("{Backspace}");
    expect(h.view.state.doc.child(0).textContent).toBe("firstTitle");
  });

  it("gives `## ` back with a Backspace right after it made a heading", async () => {
    const h = await mount("");
    h.view.focus();
    await userEvent.keyboard("## {Backspace}");

    expect(h.view.state.doc.child(0).type.name).toBe("paragraph");
    expect(h.view.state.doc.child(0).textContent).toBe("## ");
  });
});
