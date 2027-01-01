import "../index.css";
import { cleanup, fireEvent, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { mountEditor } from "../test/editor";

const marks = (): HTMLElement | null => screen.queryByRole("toolbar", { name: "選んだ文字" });
const mark = (name: string): HTMLElement => screen.getByRole("button", { name });
const pressed = (): (string | null)[] =>
  screen
    .getAllByRole("button", { pressed: true })
    .map((button) => button.getAttribute("aria-label"));

describe("what the selected words can be made", () => {
  afterEach(cleanup);

  it.each([
    ["太字", "a **word** here"],
    ["斜体", "a *word* here"],
    ["取り消し線", "a ~~word~~ here"],
    ["コード", "a `word` here"],
  ])("is offered under them: %s", async (name, saved) => {
    const h = await mountEditor("a word here");
    expect(marks()).toBeNull();
    h.select("word");
    await expect.poll(marks).not.toBeNull();
    await userEvent.click(mark(name));

    expect(h.markdown()).toBe(`${saved}\n`);
  });

  it("stays on the same words, says what they are, and takes it off again", async () => {
    const h = await mountEditor("a word here");
    h.select("word");
    await expect.poll(marks).not.toBeNull();
    await userEvent.click(mark("太字"));

    expect(h.view.hasFocus()).toBe(true);
    expect(h.view.state.selection.empty).toBe(false);
    await expect.poll(() => mark("太字").getAttribute("aria-pressed")).toBe("true");
    expect(pressed()).toStrictEqual(["太字"]);

    await userEvent.click(mark("太字"));
    expect(h.markdown()).toBe("a word here\n");
  });

  it("stands under the last of the lines", async () => {
    const h = await mountEditor("one\n\ntwo\n\nthree");
    const { doc } = h.view.state;
    h.select("one");
    await expect.poll(marks).not.toBeNull();
    const line = h.view.coordsAtPos(doc.child(0).nodeSize - 1);
    const box = marks()?.getBoundingClientRect();

    expect(box?.top).toBeGreaterThanOrEqual(line.bottom);
    expect(box?.top).toBeLessThan(line.bottom + 12);
  });

  it("is not there without words, and not for code", async () => {
    const h = await mountEditor("a word\n\n```\nsome code\n```");
    h.select("word", "end");
    expect(marks()).toBeNull();
    h.select("code");

    await expect.poll(() => h.view.state.selection.empty).toBe(false);
    expect(marks()).toBeNull();
  });

  // It would run after the pointer, under it, over the lines being selected
  it("waits for the pointer to let go", async () => {
    const h = await mountEditor("a word here");
    fireEvent.mouseDown(h.view.dom);
    h.select("word");
    expect(marks()).toBeNull();
    fireEvent.mouseUp(document);

    await expect.poll(marks).not.toBeNull();
  });

  // The menu it calls swallows the release, and nothing would have been offered from then on
  it("does not wait for a press that calls the system's menu", async () => {
    const h = await mountEditor("a word here");
    fireEvent.mouseDown(h.view.dom, { button: 2 });
    h.select("word");

    await expect.poll(marks).not.toBeNull();
  });

  it("goes away with Escape, which does not leave the page, and comes back for other words", async () => {
    let left = 0;
    const leave = (): void => {
      left += 1;
    };
    document.addEventListener("keydown", leave);
    const h = await mountEditor("a word here");
    h.select("word");
    await expect.poll(marks).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(marks).toBeNull();
    expect(left).toBe(0);

    h.select("here");
    await expect.poll(marks).not.toBeNull();
    document.removeEventListener("keydown", leave);
  });

  it("goes away when the words are left", async () => {
    const h = await mountEditor("a word here");
    h.select("word");
    await expect.poll(marks).not.toBeNull();
    h.view.dom.blur();

    await expect.poll(marks).toBeNull();
  });
});
