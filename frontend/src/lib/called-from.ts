/**
 * Where the hand was when something was called up. A board opens there (`FootSheet`), as a menu
 * does: across the window from what was pressed, it would have to be looked for.
 */
export interface Spot {
  left: number;
  top: number;
  bottom: number;
}

const PRESSED = "button, a, label, [role='button']";

/** What is wider than this was pressed somewhere along it, and the board belongs there. */
const SHORT_PX = 200;
/** And what is taller, somewhere down it: a long record. */
const LOW_PX = 64;

let spot: Spot | null = null;

/** Called from a board, the next one takes its place. */
function onBoard(on: Element | null): boolean {
  return Boolean(on?.closest(".foot-sheet"));
}

function onPress(e: PointerEvent): void {
  const on = e.target instanceof Element ? e.target : null;
  if (onBoard(on)) {
    return;
  }
  const box = (on?.closest(PRESSED) ?? on)?.getBoundingClientRect();
  const low = box !== undefined && box.height <= LOW_PX;
  spot = {
    left: box && box.width <= SHORT_PX ? box.left : e.clientX,
    top: low ? box.top : e.clientY,
    bottom: low ? box.bottom : e.clientY,
  };
}

/** A key pressed on a button is that button's; any other calls from nowhere. */
function onKey(e: KeyboardEvent): void {
  const on = document.activeElement;
  if (onBoard(on)) {
    return;
  }
  const pressed = (e.key === "Enter" || e.key === " ") && on?.matches(PRESSED);
  const box = pressed ? on?.getBoundingClientRect() : undefined;
  spot = box ? { left: box.left, top: box.top, bottom: box.bottom } : null;
}

/** Keeps track of the hand. AppLayout does it once, for every screen. */
export function followHand(): () => void {
  globalThis.addEventListener("pointerdown", onPress, true);
  globalThis.addEventListener("keydown", onKey, true);
  return () => {
    globalThis.removeEventListener("pointerdown", onPress, true);
    globalThis.removeEventListener("keydown", onKey, true);
    spot = null;
  };
}

/** What was pressed last, or null where a key did it that belongs to nothing on the page. */
export function calledFrom(): Spot | null {
  return spot;
}
