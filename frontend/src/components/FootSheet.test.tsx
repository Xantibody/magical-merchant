import { describe, it, expect, afterAll, afterEach, beforeAll } from "vitest";
import { createSignal, Show } from "solid-js";
import { page, userEvent } from "vitest/browser";
import { cleanup, render, screen } from "@solidjs/testing-library";
import FootSheet from "./FootSheet";
import PickRows from "./PickRows";
import { followHand } from "../lib/called-from";

const nothing = (): void => {
  // What a row does is the sheet's own tests' business; here it is where the board stands
};
const ROWS = ["コピー", "選択", "Note にする"].map((label) => ({
  id: label,
  label,
  run: nothing,
}));

/** A page with one button on it, that calls a board; `style` puts the button somewhere. */
function mount(style: Record<string, string>): void {
  const [open, setOpen] = createSignal(false);
  render(() => (
    <>
      <button type="button" style={{ position: "fixed", ...style }} onClick={() => setOpen(true)}>
        …
      </button>
      <Show when={open()}>
        <FootSheet label="この Note" onClose={() => setOpen(false)}>
          <PickRows rows={ROWS} />
        </FootSheet>
      </Show>
    </>
  ));
}

/** Calls it, and says where the button and the board are once it stands still. */
async function call(): Promise<{ button: DOMRect; board: DOMRect }> {
  const button = screen.getByRole("button", { name: "…" });
  await userEvent.click(button);
  const board = await screen.findByRole("dialog");
  for (const rising of document.getAnimations()) {
    rising.finish();
  }
  return { button: button.getBoundingClientRect(), board: board.getBoundingClientRect() };
}

describe("FootSheet", () => {
  let rest: () => void;

  beforeAll(async () => {
    await import("../index.css");
    rest = followHand();
  });

  afterEach(async () => {
    cleanup();
    await page.viewport(1280, 800);
  });

  afterAll(() => {
    rest();
  });

  // Called from the top of the page it came up at the lower left, and had to be looked for
  it("hangs under what was pressed on a wide window", async () => {
    await page.viewport(1280, 800);
    mount({ left: "500px", top: "100px" });
    const { button, board } = await call();

    expect(board.left).toBe(button.left);
    expect(board.top).toBe(button.bottom + 4);
  });

  it("stands on it where the window ends below", async () => {
    await page.viewport(1280, 800);
    mount({ left: "500px", bottom: "10px" });
    const { button, board } = await call();

    expect(board.left).toBe(button.left);
    expect(board.bottom).toBe(button.top - 4);
  });

  it("keeps whole inside the window when it was pressed at the right edge", async () => {
    await page.viewport(1280, 800);
    mount({ right: "10px", top: "100px" });
    const { board } = await call();

    expect(board.right).toBe(1272);
  });

  // The thumb is at the foot, wherever on the page it pressed
  it("rises from the foot on a phone, as wide as it", async () => {
    await page.viewport(390, 800);
    mount({ left: "100px", top: "100px" });
    const { board } = await call();

    expect([board.left, board.right, board.bottom]).toStrictEqual([0, 390, 800]);
  });
});
