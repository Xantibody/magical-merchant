import { createDeferred, isPending } from "solid-js";
import type { Accessor } from "solid-js";
import { errorText } from "./commands";
import type { NoteKind, SearchHit } from "./commands";
import { t } from "./i18n";
import { plainLine } from "./plain-line";

/**
 * The name of a record found. A Note is its filename (the immutable ID); a line of Scrawl has no
 * file of its own, so it is its day and its place in it.
 */
export function hitId(hit: SearchHit): string {
  return hit.kind === "scrawl" ? `${hit.date}#${hit.index ?? 0}` : (hit.filename ?? hit.date);
}

/**
 * Each record once, the newest first. Core hands a day's lines over in the order they were
 * written, and does not say when: within a day the Notes come first, then the lines from the last.
 */
export function newestFirst(hits: readonly SearchHit[]): SearchHit[] {
  const seen = new Set<string>();
  const once = hits.filter((hit) => {
    const id = hitId(hit);
    const known = seen.has(id);
    seen.add(id);
    return !known;
  });
  return once.toSorted(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      Number(a.kind === "scrawl") - Number(b.kind === "scrawl") ||
      (b.index ?? 0) - (a.index ?? 0) ||
      (b.filename ?? "").localeCompare(a.filename ?? ""),
  );
}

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

/** What a record found is called in a list of them, on one line and without its Markdown. */
export function hitWords({ kind, title, snippet }: SearchHit): string {
  // Scrawl draws a record as it was typed; what Markdown a Note's title has is read
  return (kind === "scrawl" ? title : plainLine(title)) || snippet || t().notes.untitled;
}

/** A Note or a Codex that was found: a file of its own, where a line of Scrawl is one of its day's. */
export interface FoundNote {
  kind: NoteKind;
  filename: string;
  title: string;
}

export function foundNotes(hits: readonly SearchHit[]): FoundNote[] {
  return hits.flatMap((hit) =>
    hit.kind !== "scrawl" && hit.filename
      ? [{ kind: hit.kind, filename: hit.filename, title: hitWords(hit) }]
      : [],
  );
}
