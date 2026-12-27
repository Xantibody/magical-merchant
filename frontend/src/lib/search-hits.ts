import { createDeferred, isPending } from "solid-js";
import type { Accessor } from "solid-js";
import { errorText } from "./commands";
import type { SearchHit } from "./commands";

interface Answer {
  found: SearchHit[];
  failed: string | undefined;
}

interface SearchHits {
  /** What was found last. It stands until the next answer lands, so the rows do not blink. */
  found: Accessor<SearchHit[]>;
  /** Whether `found` answers what was asked last. */
  landed: Accessor<boolean>;
  /** Why the last search could not be answered. */
  failed: Accessor<string | undefined>;
}

const NOTHING: SearchHit[] = [];

async function answer(asked: Promise<SearchHit[]>): Promise<Answer> {
  try {
    return { found: await asked, failed: undefined };
  } catch (error) {
    return { found: NOTHING, failed: errorText(error) };
  }
}

/**
 * The records `ask` finds, asked again whenever something it reads changes.
 *
 * A failed search is an answer too. It stands in the chrome around the page, where an error
 * thrown on would stop the whole app.
 */
export function createSearchHits(ask: () => Promise<SearchHit[]>): SearchHits {
  const last = createDeferred<Answer | undefined>(() => answer(ask()), {
    loadingValue: undefined,
  });
  return {
    found: () => last()?.found ?? NOTHING,
    landed: () => last() !== undefined && !isPending(() => last()),
    failed: () => last()?.failed,
  };
}
