import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@solidjs/testing-library";
import { userEvent } from "vitest/browser";
import { createSignal, flush, Show } from "solid-js";
import ThingSheet from "./ThingSheet";
import type { PickRow } from "../lib/pick";

const nothing = (): void => {
  // Stands in for a press that is not under test
};

const ROWS: PickRow[] = [
  { id: "map", label: "マップ", on: true, does: "keeps", run: nothing },
  { id: "promote", label: "Codex にする", does: "turns", hold: "押し続けて", run: nothing },
  { id: "write", label: "書く", icon: "pencil-simple", does: "changes", run: nothing },
  {
    id: "delete",
    label: "削除",
    icon: "trash",
    does: "changes",
    tone: "danger",
    hold: "押し続けて削除",
    run: nothing,
  },
];

function mount(change: { rows?: PickRow[]; onClose?: () => void } = {}): void {
  render(() => (
    <ThingSheet
      label="この Note"
      title="設計の見取り図"
      facts={<p class="sheet-line">12:34</p>}
      rows={change.rows ?? ROWS}
      onClose={change.onClose ?? nothing}
    />
  ));
}

function element(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (!found) {
    throw new Error(`expected ${selector} to be mounted`);
  }
  return found;
}

const texts = (selector: string): (string | null)[] =>
  [...document.querySelectorAll(selector)].map((one) => one.textContent);

/** What stands on the row at the foot, in order: what each is called, and the lines between. */
const atFoot = (): string[] =>
  [...element(".foot-sheet > .foot-row").children].map(
    (one) => one.getAttribute("aria-label") ?? one.className,
  );

describe("ThingSheet", () => {
  beforeAll(async () => {
    await import("../index.css");
  });

  afterEach(cleanup);

  it("says what it is about, then what is known of it", () => {
    mount();

    expect(element(".sheet-head").textContent).toBe("設計の見取り図12:34");
    expect(screen.getByRole("heading", { name: "設計の見取り図" })).toBeDefined();
  });

  it("stands the words in a row each, parted by what they do to it", () => {
    mount();

    expect(texts(".sheet-part")).toStrictEqual(["マップ オン", "Codex にする"]);
  });

  // A picture needs no row of its own: side by side they are one row, under the thumb
  it("stands the marks side by side at the foot, after the way out", () => {
    mount();

    expect(atFoot()).toStrictEqual(["閉じる", "foot-split", "書く", "削除 (押し続けて削除)"]);
    expect(texts(".foot-sheet > .foot-row")).toStrictEqual([""]);
  });

  it("folds itself before a row does its work", () => {
    const order: string[] = [];
    mount({
      onClose: () => order.push("close"),
      rows: [
        { id: "map", label: "マップ", run: () => order.push("map") },
        { id: "write", label: "書く", icon: "pencil-simple", run: () => order.push("write") },
      ],
    });

    fireEvent.click(screen.getByRole("button", { name: "マップ" }));
    fireEvent.click(screen.getByRole("button", { name: "書く" }));

    expect(order).toStrictEqual(["close", "map", "close", "write"]);
  });

  it("draws no line for a part that is not there", () => {
    mount({ rows: ROWS.filter((row) => row.icon) });

    expect(document.querySelector(".sheet-part")).toBeNull();
  });

  describe("from the keyboard", () => {
    function mountOpener(): void {
      const [open, setOpen] = createSignal(false);
      render(() => (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            ひらく
          </button>
          <Show when={open()}>
            <ThingSheet label="面" title="題" rows={ROWS} onClose={() => setOpen(false)} />
          </Show>
        </>
      ));
    }

    // It is drawn far from what called it, so Tab from there would go past it
    it("hands the keys to its first row, and back once it is put away", async () => {
      mountOpener();
      await userEvent.tab();
      await userEvent.keyboard("{Enter}");
      await waitFor(() => expect(document.activeElement?.textContent).toBe("マップ オン"));

      fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
      flush();

      await waitFor(() => expect(document.activeElement?.textContent).toBe("ひらく"));
    });

    it("takes nothing from a pointer: what is typed into under it keeps its caret", async () => {
      mountOpener();
      await userEvent.click(screen.getByRole("button", { name: "ひらく" }));
      await waitFor(() => expect(screen.getByRole("dialog")).toBeDefined());

      expect(element(".foot-sheet").contains(document.activeElement)).toBe(false);
    });
  });

  it("holds what cannot be taken back, under its mark as under a word", async () => {
    const run = vi.fn<() => void>();
    mount({ rows: [{ ...ROWS[3], run }] });
    const bin = screen.getByRole("button", { name: /^削除/u });
    const press = (type: string): void => {
      fireEvent(bin, new PointerEvent(type, { pointerType: "mouse", bubbles: true }));
    };

    press("pointerdown");
    await waitFor(() =>
      expect(bin.querySelector<HTMLElement>(".hold-button-fill")?.style.transform).not.toBe(
        "scaleX(0)",
      ),
    );
    press("pointerup");
    await waitFor(() => expect(bin.textContent).toBe("押し続けて削除"));
    expect(run).not.toHaveBeenCalled();

    press("pointerdown");
    await waitFor(() => expect(run).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });
});
