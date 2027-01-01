import "../index.css";
import { cleanup } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { mountEditor } from "../test/editor";

const FENCE = "```";

describe("A code fence typed by hand", () => {
  afterEach(cleanup);

  // It stayed as text, and took everything written after it into the code
  it("ends the code at the closing fence, and what follows is prose again", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(`${FENCE}ts{Enter}const a = 1;{Enter}${FENCE}after`);

    expect(h.markdown()).toBe("```ts\nconst a = 1;\n```\n\nafter\n");
  });

  it("does not leave a blank line for the Enter the hand types after the closing fence", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(`${FENCE}{Enter}a{Enter}${FENCE}{Enter}after{Enter}next`);

    expect(h.markdown()).toBe("```\na\n```\n\nafter\n\nnext\n");
  });

  it("puts a paragraph between the code and what already stands under it", async () => {
    const h = await mountEditor("```\na\n```\n\nunder");
    h.select("a", "end");
    await userEvent.keyboard(`{Enter}${FENCE}between`);

    expect(h.markdown()).toBe("```\na\n```\n\nbetween\n\nunder\n");
  });

  it("gives the closing fence back with a Backspace right after it", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(`${FENCE}{Enter}a{Enter}${FENCE}{Backspace}`);

    expect(h.view.state.doc.child(0).textContent).toBe("a\n```");
  });

  it.each([
    ["in the middle of the code", "```\na\nb\n```", "a"],
    ["in a block that is Markdown itself", "```md\na\n```", "a"],
  ])("keeps a fence %s", async (_where, source, line) => {
    const h = await mountEditor(source);
    h.select(line, "end");
    await userEvent.keyboard(`{Enter}${FENCE}`);

    expect(h.view.state.doc.child(0).textContent).toContain(FENCE);
  });

  // The first block of an item has to be a paragraph, so the rule used to decline there
  it("takes the code out of the list when the fence is all an item holds", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(`- item{Enter}${FENCE}sh{Enter}ls`);

    expect(h.markdown()).toBe("* item\n\n```sh\nls\n```\n");
  });

  it("starts the code on the line a Shift+Enter made", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(`text{Shift>}{Enter}{/Shift}${FENCE}js{Enter}a`);

    expect(h.markdown()).toBe("text\n\n```js\na\n```\n");
  });

  it("gives the opening fence back with a Backspace right after it", async () => {
    const h = await mountEditor();
    await userEvent.keyboard(`- item{Enter}${FENCE} {Backspace}`);

    expect(h.container.querySelectorAll("li")).toHaveLength(2);
    expect(h.container.querySelectorAll("li")[1].textContent).toBe("``` ");
  });
});
