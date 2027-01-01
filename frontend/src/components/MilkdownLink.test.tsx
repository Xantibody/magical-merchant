import "../index.css";
import { cleanup } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { mountEditor } from "../test/editor";

/** `userEvent.keyboard` reads one bracket as the start of a key's name. */
const keys = (text: string): string => text.replaceAll("[", "[[");

describe("a link typed as Markdown", () => {
  afterEach(cleanup);

  // It stayed as text and was saved escaped, so the viewer read the brackets and the address
  // out loud too
  it("becomes a link at its last bracket, and what follows is outside it", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(keys("see [the docs](https://example.com/a_b) now"));

    const link = h.view.dom.querySelector("a");
    expect(link?.textContent).toBe("the docs");
    expect(link?.getAttribute("href")).toBe("https://example.com/a_b");
    expect(h.markdown()).toBe("see [the docs](https://example.com/a_b) now\n");
  });

  it("keeps the bold inside its words", async () => {
    const h = await mountEditor("[a **b**");
    await userEvent.keyboard("](https://example.com)");

    expect(h.markdown()).toBe("[a **b**](https://example.com)\n");
  });

  it("gives the typed form back to a Backspace", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(keys("[a](b.md)"));
    expect(h.view.dom.querySelector("a")).not.toBeNull();
    await userEvent.keyboard("{Backspace}");

    expect(h.view.dom.querySelector("a")).toBeNull();
    expect(h.view.state.doc.textContent).toBe("[a](b.md)");
  });

  it.each([
    ["an image", "![a](b.png)"],
    ["a script", "[a](javascript:void0)"],
    ["no words", "[ ](https://example.com)"],
    ["a pair of brackets in code", "`[a](b.md)`"],
  ])("leaves %s as it was typed", async (_name, text) => {
    const h = await mountEditor();
    await userEvent.keyboard(keys(text));

    expect(h.view.dom.querySelector("a")).toBeNull();
  });

  it("leaves code as it was typed", async () => {
    const h = await mountEditor("```\nx\n```");
    h.select("x", "end");
    await userEvent.keyboard(keys("[a](b.md)"));

    expect(h.markdown()).toBe("```\nx[a](b.md)\n```\n");
  });
});
