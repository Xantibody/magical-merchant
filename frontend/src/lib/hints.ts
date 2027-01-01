/**
 * Whether ⌘ (Ctrl) is being held, which is the question a wide window's key sheet answers: what can
 * be done from here, and with which key (`lib/key-rows.ts`). Holding it is asking to be shown the
 * keys; what is hidden does not have to turn into a permanent cheat sheet for that.
 */

import { createSignal, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";

/** From press to sheet. A normal shortcut, pressed and released at once, shows nothing. */
export const HINT_HOLD_MS = 300;

const MODIFIER_KEYS = new Set(["Meta", "Control"]);

/**
 * Keys that do nothing on their own and only accompany ⌘. The sheet says "⌘⇧S",
 * so that ⇧ cannot be the key that hides it.
 */
const COMPANION_KEYS = new Set(["Shift", "Alt", "CapsLock"]);

export interface Hints {
  visible: Accessor<boolean>;
  keyDown: (e: KeyboardEvent) => void;
  keyUp: (e: KeyboardEvent) => void;
  /** Any move of the pointer over the page. */
  pointer: (e: MouseEvent) => void;
  hide: () => void;
}

/** A touch-only device has no modifier key. */
function supportsHover(): boolean {
  return !globalThis.matchMedia("(hover: none)").matches;
}

export function createHints(enabled: boolean = supportsHover()): Hints {
  const [visible, setVisible] = createSignal(false);
  let timer: ReturnType<typeof setTimeout> | undefined;

  const stopWaiting = (): void => {
    clearTimeout(timer);
    timer = undefined;
  };
  onCleanup(stopWaiting);

  const hide = (): void => {
    stopWaiting();
    setVisible(false);
  };

  const keyDown = (e: KeyboardEvent): void => {
    if (!enabled) {
      return;
    }
    // Over a sheet that is up it is the first half of a key read there. Before that ⌘ and it are
    // on the way to a shortcut, and to one the system may keep: after ⌘⇧4 nothing more arrives
    if (COMPANION_KEYS.has(e.key)) {
      stopWaiting();
      return;
    }
    // A key other than a modifier means that shortcut is about to run. Boards
    // left on the screen it lands on make it unclear what just happened
    if (!MODIFIER_KEYS.has(e.key)) {
      hide();
      return;
    }
    // Repeats belong to a hold already counted, and one taken down stays down until the next
    if (e.repeat || e.shiftKey || e.altKey || timer || visible()) {
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      setVisible(true);
    }, HINT_HOLD_MS);
  };

  /** Hide the moment it is released. Releasing only ⇧ means ⌘ is still held. */
  const keyUp = (e: KeyboardEvent): void => {
    if (!COMPANION_KEYS.has(e.key)) {
      hide();
    }
  };

  /** A release that went to something over the window (the system's own screenshot) is seen here. */
  const pointer = (e: MouseEvent): void => {
    if (visible() && !e.metaKey && !e.ctrlKey) {
      hide();
    }
  };

  return { visible, keyDown, keyUp, pointer, hide };
}
