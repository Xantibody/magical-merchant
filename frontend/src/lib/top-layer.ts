/**
 * What stands over the page, or is open on it, and which of it one step back takes away. The
 * strokes, Android's back and the word at the foot all go by this one order.
 */

export interface OpenLayers {
  /** A sheet risen from the foot (`FootSheet.tsx`): the topmost of all. */
  sheet: boolean;
  /** The one line called up at the foot. */
  jot: boolean;
  /** The page alone, its chrome put away. */
  paper: boolean;
  /** The screen has a level under it (a note over its list, writing over reading). */
  level: boolean;
}

/** Whatever floats comes first, then the screen's own level. Null: there is nothing left to leave. */
export function topLayer(open: OpenLayers): keyof OpenLayers | null {
  const order = ["sheet", "jot", "paper", "level"] as const;
  return order.find((layer) => open[layer]) ?? null;
}
