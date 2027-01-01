/**
 * What stands over the page, or is open on it, and which of it one step back takes away. The
 * strokes, Android's back and the word at the foot all go by this one order.
 */

export interface OpenLayers {
  /** What was called up, a sheet or the column at the left: the topmost of all. */
  sheet: boolean;
  /** The one line called up at the foot. */
  jot: boolean;
  /** The page alone, its chrome put away. */
  paper: boolean;
  /** The screen is in the middle of something: writing over reading, a version compared. */
  level: boolean;
}

/** Whatever floats comes first, then the screen's own level. Null: there is nothing left to leave. */
export function topLayer(open: OpenLayers): keyof OpenLayers | null {
  const order = ["sheet", "jot", "paper", "level"] as const;
  return order.find((layer) => open[layer]) ?? null;
}
