/** A line of text, or the box it is seen through, in the window. */
interface Span {
  top: number;
  bottom: number;
}

/** Where rows about a line go: hung under it, or standing on it, and how tall they may be. */
interface LineRoom {
  up: boolean;
  height: number;
}

/**
 * Under the line, where they are read next, unless they do not fit there and there is more room
 * over it: on a phone the line being typed is often the last one over the keyboard.
 */
export function lineRoom(line: Span, seen: Span, wanted: number): LineRoom {
  const below = Math.max(0, seen.bottom - line.bottom);
  const above = Math.max(0, line.top - seen.top);
  const up = below < wanted && above > below;
  return { up, height: up ? above : below };
}

/** What of the window is seen of what scrolls in `box`, over any keyboard. */
export function seenThrough(box: Element | undefined): Span {
  const view = globalThis.visualViewport;
  const top = view?.offsetTop ?? 0;
  const bottom = top + (view?.height ?? globalThis.innerHeight);
  const rect = box?.getBoundingClientRect();
  return rect
    ? { top: Math.max(top, rect.top), bottom: Math.min(bottom, rect.bottom) }
    : { top, bottom };
}
