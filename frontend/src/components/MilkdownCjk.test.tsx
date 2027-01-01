import "../index.css";
import { cleanup } from "@solidjs/testing-library";
import { afterEach, describe, expect, it } from "vitest";
import { toggleStrongCommand } from "@milkdown/kit/preset/commonmark";
import { callCommand } from "@milkdown/kit/utils";
import { mountEditor } from "../test/editor";

describe("marks that touch Japanese brackets and stops in the editor", () => {
  afterEach(cleanup);

  // Read as plain asterisks, they were saved escaped: opening a Note and typing one letter
  // was enough to lose the bold from its file
  it.each([
    ["これは**「太字」**です", "strong", "「太字」"],
    ["**重要。**次の文", "strong", "重要。"],
    ["*「斜体」*です", "em", "「斜体」"],
    ["前の~~「消し」~~した", "del", "「消し」"],
    ["~~「消し」~~した", "del", "「消し」"],
  ])("reads %s and writes it back as it was", async (source, tag, words) => {
    const h = await mountEditor(source);

    expect(h.view.dom.querySelector(tag)?.textContent).toBe(words);
    expect(h.markdown()).toBe(`${source}\n`);
  });

  it("saves bold put on bracketed words without turning the letters beside it into codes", async () => {
    const h = await mountEditor("これは「太字」です");
    h.select("「太字」");
    h.editor.action(callCommand(toggleStrongCommand.key));

    expect(h.markdown()).toBe("これは**「太字」**です\n");
  });

  it("leaves a tilde between spaces as a tilde", async () => {
    const h = await mountEditor("10 ~ 20 と 30 ~ 40");

    expect(h.view.dom.querySelector("del")).toBeNull();
  });
});
