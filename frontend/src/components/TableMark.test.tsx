import "../index.css";
import { cleanup, render, screen } from "@solidjs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import TableMark from "./TableMark";
import { mountEditor } from "../test/editor";

const mark = (): HTMLElement | null => screen.queryByRole("button", { name: "表" });

describe("TableMark", () => {
  afterEach(cleanup);

  // A row is there only while pressing it would do something, and so is a mark
  it("stands only while the caret is in a table", async () => {
    const { editor, select } = await mountEditor("| H1 |\n| --- |\n| a |\n\nafter");
    render(() => <TableMark editor={editor} onPress={() => {}} />);
    expect(mark()).toBeNull();

    select("a", "end");
    await expect.poll(mark).not.toBeNull();

    select("after", "end");
    await expect.poll(mark).toBeNull();
  });

  // The sheet it calls acts on the cell the caret is in
  it("leaves the caret where it is when it is pressed", async () => {
    const pressed = vi.fn<() => void>();
    const { editor, view, select } = await mountEditor("| H1 |\n| --- |\n| a |\n");
    render(() => <TableMark editor={editor} onPress={pressed} />);
    select("a", "end");
    const at = view.state.selection;

    await userEvent.click(await screen.findByRole("button", { name: "表" }));

    expect(pressed).toHaveBeenCalledTimes(1);
    expect(view.hasFocus()).toBe(true);
    expect(view.state.selection.eq(at)).toBe(true);
  });
});
