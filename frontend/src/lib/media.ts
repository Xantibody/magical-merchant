import { createSignal, onCleanup } from "solid-js";
import type { Accessor } from "solid-js";

/** The width from which a column of text has room beside it: a computer's window, not a phone. */
const WIDE_QUERY = "(min-width: 768px)";

/** Whether `query` matches, followed as the window is resized. */
function createMedia(query: string): Accessor<boolean> {
  const media = globalThis.matchMedia(query);
  const [matches, setMatches] = createSignal(media.matches);
  const onChange = (e: MediaQueryListEvent): void => {
    setMatches(e.matches);
  };
  media.addEventListener("change", onChange);
  onCleanup(() => media.removeEventListener("change", onChange));
  return matches;
}

/**
 * Whether something can rest on the screen without pressing it, as a mouse does. Such a device has
 * a keyboard of its own too, so nothing comes up over the foot of its window however narrow it is.
 */
export function hasPointer(): boolean {
  return globalThis.matchMedia("(hover: hover)").matches;
}

/**
 * Whether the window is wide, followed as it is resized. The chrome mounts a different shape
 * per width (a sheet's own field or the foot's), not only a different style: a hidden copy would
 * still read the data and hold a draft of its own.
 */
export function createWide(): Accessor<boolean> {
  return createMedia(WIDE_QUERY);
}
