import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRoot, flush } from "solid-js";
import { landing } from "../test-landing";
import { HINT_HOLD_MS, createHints } from "./hints";

function press(key: string, init: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  return new KeyboardEvent("keydown", { key, ...init });
}

/** createHints uses onCleanup. Do not create it where it has no owner */
function withHints(enabled: boolean, run: (hints: ReturnType<typeof createHints>) => void): void {
  const [hints, dispose] = createRoot((d) => [createHints(enabled), d]);
  run(landing(hints));
  dispose();
}

describe("createHints", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays hidden until the modifier has been held long enough", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      expect(hints.visible()).toBe(false);

      vi.advanceTimersByTime(HINT_HOLD_MS - 1);
      flush();
      expect(hints.visible()).toBe(false);

      vi.advanceTimersByTime(1);
      flush();
      expect(hints.visible()).toBe(true);
    });
  });

  it("accepts Control as the modifier too", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Control"));
      vi.advanceTimersByTime(HINT_HOLD_MS);
      flush();

      expect(hints.visible()).toBe(true);
    });
  });

  // Someone who typed ⌘N wants to make a note, not to read the keys
  it("gives up as soon as the held modifier turns into a shortcut", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      hints.keyDown(press("n", { metaKey: true }));
      vi.advanceTimersByTime(HINT_HOLD_MS * 2);
      flush();

      expect(hints.visible()).toBe(false);
    });
  });

  it("takes the hints back down while they are showing", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      vi.advanceTimersByTime(HINT_HOLD_MS);
      flush();

      hints.hide();

      expect(hints.visible()).toBe(false);
    });
  });

  // In some environments holding the modifier delivers keydown over and over. Restarting
  // the count each time means the keys never appear however long it is held
  it("does not restart the wait on a repeated keydown", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      vi.advanceTimersByTime(HINT_HOLD_MS - 50);
      flush();
      hints.keyDown(press("Meta", { repeat: true }));
      vi.advanceTimersByTime(50);
      flush();

      expect(hints.visible()).toBe(true);
    });
  });

  // A shortcut pressed while the keys show takes them down with ⌘ still held. The
  // keydowns still arriving are the same hold, not a new question
  it("does not come back for the rest of a hold it was taken down in", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      vi.advanceTimersByTime(HINT_HOLD_MS);
      hints.hide();

      hints.keyDown(press("Meta", { repeat: true }));
      vi.advanceTimersByTime(HINT_HOLD_MS * 2);

      expect(hints.visible()).toBe(false);
    });
  });

  // The board says "⌘⇧S". If it vanished the moment that ⇧ was pressed, it could not be
  // pressed as read
  it("stays up while Shift joins the held modifier", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      vi.advanceTimersByTime(HINT_HOLD_MS);
      flush();

      hints.keyDown(press("Shift", { metaKey: true, shiftKey: true }));
      expect(hints.visible()).toBe(true);

      hints.keyUp(press("Shift", { metaKey: true }));
      expect(hints.visible()).toBe(true);

      hints.keyUp(press("Meta"));
      expect(hints.visible()).toBe(false);
    });
  });

  // ⌘⇧4 takes a picture of the screen, and macOS keeps the 4 and every release after it to
  // itself. The keys would come up over what the picture was for, and stay
  it("does not come up for a ⌘ that Shift joins before it is long enough", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      hints.keyDown(press("Shift", { metaKey: true, shiftKey: true }));
      vi.advanceTimersByTime(HINT_HOLD_MS * 2);
      flush();
      expect(hints.visible()).toBe(false);

      hints.keyUp(press("Shift", { metaKey: true }));
      hints.keyUp(press("Meta"));
      hints.keyDown(press("Shift", { shiftKey: true }));
      hints.keyDown(press("Meta", { metaKey: true, shiftKey: true }));
      vi.advanceTimersByTime(HINT_HOLD_MS * 2);
      flush();
      expect(hints.visible()).toBe(false);
    });
  });

  // The release can go to whatever the system put over the window. The pointer still says what is
  // held, so the first move of it over the page tells
  it("goes once the pointer moves with nothing held", () => {
    withHints(true, (hints) => {
      hints.keyDown(press("Meta"));
      vi.advanceTimersByTime(HINT_HOLD_MS);
      flush();

      hints.pointer(new PointerEvent("pointermove", { metaKey: true }));
      expect(hints.visible()).toBe(true);

      hints.pointer(new PointerEvent("pointermove"));
      expect(hints.visible()).toBe(false);
    });
  });

  // A touch-only device has no modifier key, and nowhere to show them
  it("never shows anything where there is no hover", () => {
    withHints(false, (hints) => {
      hints.keyDown(press("Meta"));
      vi.advanceTimersByTime(HINT_HOLD_MS * 2);
      flush();

      expect(hints.visible()).toBe(false);
    });
  });
});
