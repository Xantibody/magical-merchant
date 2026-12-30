import { describe, it, expect, afterEach, beforeAll, vi } from "vitest";
import type { JSX } from "@solidjs/web";
import { render, screen, fireEvent, cleanup } from "@solidjs/testing-library";
import { page } from "vitest/browser";
import { createSheetPress, foldSheet, sheetStanding } from "./SheetPress";
import type { DropTarget, PickRow } from "../lib/pick";

interface TriggerProps {
  rows: PickRow[];
  targetAt?: (x: number, y: number) => DropTarget | null;
}

/** A word at the foot whose only job is to list. */
function Trigger(props: TriggerProps): JSX.Element {
  const press = createSheetPress({
    rows: () => props.rows,
    label: () => "作る",
    holdMs: 0,
    carry: () => (props.targetAt ? { label: "行の上で離す", targetAt: props.targetAt } : null),
  });
  return (
    <div class="foot-row" style={{ position: "fixed", bottom: "0", left: "0" }}>
      <button
        type="button"
        class="foot-word sheet-trigger"
        {...press.handlers}
        onClick={(e) => {
          if (press.shouldClick()) {
            press.stand(e.currentTarget);
          }
        }}
      >
        作る
      </button>
      {press.view()}
    </div>
  );
}

const base = { pointerId: 7, button: 0 };

/** The middle of whatever carries `name`. */
function on(name: string): { clientX: number; clientY: number } {
  const box = screen.getByRole("button", { name }).getBoundingClientRect();
  return { clientX: box.left + 10, clientY: box.top + box.height / 2 };
}

function mount(change: Partial<TriggerProps> = {}) {
  const note = vi.fn<() => void>();
  const line = vi.fn<() => void>();
  const rows: PickRow[] = [
    { id: "note", label: "Note を作る", run: note },
    { id: "jot", label: "Scrawl に 1 行", run: line },
  ];
  render(() => <Trigger rows={rows} {...change} />);
  return { note, line, trigger: screen.getByRole("button", { name: "作る" }) };
}

describe("createSheetPress", () => {
  beforeAll(async () => {
    await import("../index.css");
    await page.viewport(390, 844);
  });

  afterEach(cleanup);

  it("chooses the row the press slides onto and lets go of", () => {
    const { note, line, trigger } = mount();

    fireEvent.pointerDown(trigger, { ...base, ...on("作る") });
    fireEvent.pointerMove(trigger, { ...base, ...on("Note を作る") });
    expect(document.querySelector(".pick-row--under")?.textContent).toBe("Note を作る");
    fireEvent.pointerUp(trigger, { ...base, ...on("Note を作る") });

    expect(note).toHaveBeenCalledTimes(1);
    expect(line).not.toHaveBeenCalled();
    expect(sheetStanding()).toBe(false);
  });

  // The click a release ends with lands on whatever has risen under the finger
  it("stands for a tap once let go in place, and that press's own click chooses nothing", () => {
    const { line, trigger } = mount();
    const at = on("作る");

    fireEvent.pointerDown(trigger, { ...base, ...at });
    fireEvent.pointerUp(trigger, { ...base, ...at });
    fireEvent.click(screen.getByRole("button", { name: "Scrawl に 1 行" }));
    expect(line).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByRole("button", { name: "Scrawl に 1 行" }));
    fireEvent.click(screen.getByRole("button", { name: "Scrawl に 1 行" }));

    expect(line).toHaveBeenCalledTimes(1);
  });

  // The word that called it is where close now is, so the thumb does not travel
  it("puts close where the word that raised it was", () => {
    const { trigger } = mount();
    const from = trigger.getBoundingClientRect();

    fireEvent.click(trigger);
    for (const rising of document.getAnimations()) {
      rising.finish();
    }
    const close = screen.getByRole("button", { name: "閉じる" });
    const strokes = close.querySelector("path") as SVGPathElement;

    // The strokes stand where the word's first letter did. The box they are pressed by is wider
    expect(Math.abs(strokes.getBoundingClientRect().left - from.left)).toBeLessThan(2);
    expect(close.getBoundingClientRect().top).toBeCloseTo(from.top, 0);
  });

  it("folds on Esc, and for the system's back", () => {
    const { trigger } = mount();

    fireEvent.click(trigger);
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(sheetStanding()).toBe(false);

    fireEvent.click(trigger);
    expect(sheetStanding()).toBe(true);
    foldSheet();
    expect(sheetStanding()).toBe(false);
  });

  // 7: slid on past the sheet, the word is carried into the page and dropped where it should land
  it("carries the word past the sheet, says what letting go does, and does it", () => {
    const drop = vi.fn<() => void>();
    const row = {
      label: "「短いメモ」の末尾に書く",
      box: { left: 0, top: 80, width: 390, height: 47 },
      drop,
    };
    // Over nothing at first, then over the row
    const targetAt = vi
      .fn<() => typeof row | null>()
      .mockReturnValueOnce(null)
      .mockReturnValue(row);
    const { note, line, trigger } = mount({ targetAt });

    fireEvent.pointerDown(trigger, { ...base, ...on("作る") });
    fireEvent.pointerMove(trigger, { ...base, clientX: 100, clientY: 400 });
    expect(document.querySelector(".carry-words")?.textContent).toBe("行の上で離す");
    fireEvent.pointerMove(trigger, { ...base, clientX: 100, clientY: 100 });
    expect(document.querySelector(".carry-words")?.textContent).toBe("「短いメモ」の末尾に書く");
    fireEvent.pointerUp(trigger, { ...base, clientX: 100, clientY: 100 });

    expect(drop).toHaveBeenCalledTimes(1);
    expect([note.mock.calls, line.mock.calls]).toStrictEqual([[], []]);
  });
});
