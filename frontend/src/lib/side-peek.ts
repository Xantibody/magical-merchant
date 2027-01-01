/**
 * The column at the left, called by the pointer alone: rested at the window's edge it comes, and
 * away from it, it goes. What is asked for (by the word at the foot, by a key) stands until it is
 * put away and is the shell's; this is only looked at.
 */

import { createSignal, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";

/** The strip that answers. A page starts further in, and a scroll bar is at the other side. */
const EDGE_PX = 8;

/** A pointer thrown at the corner, or crossing to another window, is gone before this. */
const OPEN_MS = 250;

/** The pointer may leave and come back: over a corner, past the edge of a row. */
const CLOSE_MS = 300;

interface SidePeekDeps {
  /** Whether the edge answers now: not while something is called up. */
  may: () => boolean;
  /** Whether `target` is in the column. */
  inside: (target: EventTarget | null) => boolean;
  /** Whether it stays without the pointer: its field is typed in, a sheet rose from it. */
  held: () => boolean;
}

export interface SidePeek {
  shown: Accessor<boolean>;
  close: () => void;
  /** Every move of a pointer over the window. */
  move: (e: PointerEvent) => void;
  /** The pointer left the window. */
  leave: (e: PointerEvent) => void;
}

export function createSidePeek({ may, inside, held }: SidePeekDeps): SidePeek {
  const [shown, setShown] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Where the pointer was last, off the column. */
  let at: [number, number] = [0, 0];

  const forget = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };
  onCleanup(forget);

  /** Once `wait` has passed with nothing against it. Asked again meanwhile, it goes on counting. */
  const later = (wait: number, act: () => void): void => {
    timer ??= setTimeout(() => {
      timer = undefined;
      act();
    }, wait);
  };
  /** Unless the column has come to the pointer: it slides in under one that is still by then. */
  const goLater = ({ clientX, clientY }: PointerEvent): void => {
    at = [clientX, clientY];
    later(CLOSE_MS, () => {
      if (!held() && !inside(document.elementFromPoint(...at))) {
        setShown(false);
      }
    });
  };

  return {
    shown,
    close: () => {
      forget();
      setShown(false);
    },
    move: (e) => {
      if (e.pointerType !== "mouse") {
        return;
      }
      if (shown()) {
        if (inside(e.target) || held()) {
          forget();
        } else {
          goLater(e);
        }
      } else if (e.clientX <= EDGE_PX && e.buttons === 0 && may()) {
        later(OPEN_MS, () => setShown(may()));
      } else {
        forget();
      }
    },
    leave: (e) => {
      if (!shown()) {
        forget();
      } else if (e.clientX > EDGE_PX) {
        // Past the edge it came from, the pointer has only overshot: it is on its way back
        goLater(e);
      }
    },
  };
}
