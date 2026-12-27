import { createEffect, createSignal, untrack } from "solid-js";
import type { Accessor } from "solid-js";

/**
 * Return an Accessor that catches up delayMs after source stops changing.
 * Read by a computation that asks core, it gathers up reads that cannot afford to be
 * issued on every keystroke, such as a search.
 */
export function createDebouncedAccessor(
  source: Accessor<string>,
  delayMs: number,
): Accessor<string> {
  // The first value is taken once, on purpose: every later one goes through the timer
  const [value, setValue] = createSignal(untrack(source));
  createEffect(source, (next) => {
    const timer = setTimeout(() => setValue(next), delayMs);
    return () => clearTimeout(timer);
  });
  return value;
}
