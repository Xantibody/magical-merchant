import { createRoot, flush } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSidePeek } from "./side-peek";
import type { SidePeek } from "./side-peek";

const COLUMN = document.createElement("nav");

const at = (clientX: number, change: PointerEventInit = {}): PointerEvent =>
  new PointerEvent("pointermove", { clientX, pointerType: "mouse", ...change });

/** A move over the column itself, as the window hears it. */
const over = (clientX: number): PointerEvent => {
  const e = at(clientX);
  Object.defineProperty(e, "target", { value: COLUMN });
  return e;
};

describe("createSidePeek", () => {
  let may: boolean;
  let held: boolean;
  let peek: SidePeek;
  let dispose: () => void;

  const shownAfter = (ms: number): boolean => {
    vi.advanceTimersByTime(ms);
    flush();
    return peek.shown();
  };
  /** The pointer has rested at the edge, and the column is up. */
  const called = (): void => {
    peek.move(at(3));
    shownAfter(250);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    may = true;
    held = false;
    createRoot((stop) => {
      dispose = stop;
      peek = createSidePeek({
        may: () => may,
        inside: (target) => target === COLUMN,
        held: () => held,
      });
    });
  });

  afterEach(() => {
    dispose();
    vi.useRealTimers();
  });

  it("comes once the pointer has rested at the edge", () => {
    peek.move(at(3));

    expect(shownAfter(249)).toBe(false);
    expect(shownAfter(1)).toBe(true);
  });

  // Wobbling there is resting there: each move would otherwise start the wait over
  it("counts on from the first move at the edge", () => {
    peek.move(at(3));
    shownAfter(200);
    peek.move(at(5));

    expect(shownAfter(50)).toBe(true);
  });

  it.each([
    ["away again before that", () => peek.move(at(40))],
    ["out of the window", () => peek.leave(at(-5))],
  ])("does not come for a pointer that is %s", (_, gone) => {
    peek.move(at(3));
    shownAfter(100);
    gone();

    expect(shownAfter(1000)).toBe(false);
  });

  it.each([
    ["a finger", { pointerType: "touch" }],
    ["a pointer that is dragging", { buttons: 1 }],
    ["a pointer further in", { clientX: 9 }],
  ])("does not come for %s", (_, change) => {
    peek.move(at(3, change));

    expect(shownAfter(1000)).toBe(false);
  });

  it("does not come over something called up, nor when that came first", () => {
    may = false;
    peek.move(at(3));
    expect(shownAfter(1000)).toBe(false);

    may = true;
    peek.move(at(3));
    may = false;
    expect(shownAfter(1000)).toBe(false);
  });

  it("goes once the pointer has been away from it a moment", () => {
    called();
    peek.move(at(400));

    expect(shownAfter(299)).toBe(true);
    expect(shownAfter(1)).toBe(false);
  });

  it("stays while the pointer is over it, and for one that comes back", () => {
    called();
    peek.move(over(200));
    expect(shownAfter(1000)).toBe(true);

    peek.move(at(400));
    shownAfter(200);
    peek.move(over(230));
    expect(shownAfter(1000)).toBe(true);
  });

  // A quick hand is where it wants to be before the column has slid that far, and moves no more
  it("stays for a pointer it has come to lie under", () => {
    COLUMN.style.cssText = "position: fixed; inset: 0 auto 0 0; width: 240px";
    called();
    peek.move(at(100));
    document.body.append(COLUMN);

    expect(shownAfter(1000)).toBe(true);

    peek.move(at(400));
    expect(shownAfter(300)).toBe(false);
    COLUMN.remove();
  });

  it("stays without the pointer while it is typed in", () => {
    called();
    held = true;
    peek.move(at(400));

    expect(shownAfter(1000)).toBe(true);
  });

  // The pointer thrown at the edge goes past it, off the window: it is on its way back
  it("stays for a pointer past the edge it came from, and goes for one off another side", () => {
    called();
    peek.leave(at(-5));
    expect(shownAfter(1000)).toBe(true);

    peek.leave(at(300));
    expect(shownAfter(300)).toBe(false);
  });

  it("goes at once when it is closed, and does not come back by itself", () => {
    called();
    peek.close();
    flush();

    expect(peek.shown()).toBe(false);
    expect(shownAfter(1000)).toBe(false);
  });
});
