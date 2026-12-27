import { createDeferred } from "solid-js";
import type { SourceAccessor } from "solid-js";

async function quietly<T>(reading: Promise<T>): Promise<T | undefined> {
  try {
    return await reading;
  } catch (error) {
    console.error(error);
    return undefined;
  }
}

/**
 * What a page shows beside its own data: a Codex's versions, the records that point here, the
 * tags worth suggesting. Undefined until it is read, and the last value stands while it is read
 * again (`refresh`), so nothing blinks.
 *
 * A failed read leaves it undefined. The page is still worth reading without it, and an error
 * handed on would take the whole page to its error screen.
 *
 * `read` returns undefined, without a promise, when there is nothing to read. What it depends on
 * has to be read before its first `await`.
 */
export function createAside<T>(read: () => Promise<T> | undefined): SourceAccessor<T | undefined> {
  return createDeferred<T | undefined>(
    () => {
      const reading = read();
      return reading && quietly(reading);
    },
    { loadingValue: undefined },
  );
}
