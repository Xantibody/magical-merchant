/** A line of text, in the window. */
interface Span {
  top: number;
  bottom: number;
}

/** What is seen of the page, in the window. */
interface Seen extends Span {
  left: number;
  right: number;
}

/** Where a board about a line goes: hung under it, or standing on it, and how tall it may be. */
interface LineRoom {
  up: boolean;
  height: number;
}

/** How far a board keeps from the edges of what is seen. */
const EDGE = 8;

/**
 * On the side of the line it was asked for, unless it does not fit there and there is more room on
 * the other. Under it is where it is read next; on a phone the line being typed is often the last
 * one over the keyboard.
 */
export function lineRoom(line: Span, seen: Span, wanted: number, over = false): LineRoom {
  const below = Math.max(0, seen.bottom - line.bottom);
  const above = Math.max(0, line.top - seen.top);
  const up = over ? above >= wanted || above >= below : below < wanted && above > below;
  return { up, height: up ? above : below };
}

/** As near to `left` as something this wide can begin and still be seen whole. */
export function keepIn(left: number, width: number, seen: { left: number; right: number }): number {
  return Math.max(seen.left, Math.min(left, seen.right - width));
}

/** What of the window is seen of what scrolls in `box`, over any keyboard. */
export function seenThrough(box?: Element): Seen {
  const view = globalThis.visualViewport;
  const top = view?.offsetTop ?? 0;
  const bottom = top + (view?.height ?? globalThis.innerHeight);
  const rect = box?.getBoundingClientRect();
  return {
    top: Math.max(top, rect?.top ?? top),
    bottom: Math.min(bottom, rect?.bottom ?? bottom),
    left: Math.max(0, rect?.left ?? 0) + EDGE,
    right: Math.min(globalThis.innerWidth, rect?.right ?? globalThis.innerWidth) - EDGE,
  };
}
