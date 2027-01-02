/**
 * What a search is narrowed to: words, tags, one kind, one period. The search is the one way to
 * look across the three surfaces, so there is one meaning to each (ADR 0015): tags are AND,
 * because adding a condition has to narrow.
 *
 * Pure functions; the date comes in as an argument, so a test does not depend on its day.
 */

import type { HitKind, SearchFilter } from "./commands";
import { toIsoDate, weekStart } from "./day-labels";
import { normalizeTag, parseTags, sameTag, splitTagged } from "./tags";
import { typedDays } from "./typed-day";

export type SearchKind = HitKind | "all";
export type SearchPeriod = "any" | "today" | "week" | "month";

export const SEARCH_KINDS: readonly SearchKind[] = ["all", "scrawl", "note", "codex"];
export const SEARCH_PERIODS: readonly SearchPeriod[] = ["any", "today", "week", "month"];

/** core's `MAX_HITS`. A list this long may have stopped short, and says so. */
export const SEARCH_CAP = 100;

export interface SearchCondition {
  text: string;
  /** Tags pressed. A `#tag` typed in `text` counts too (`searchArgs`). */
  tags: string[];
  kind: SearchKind;
  period: SearchPeriod;
}

export function hasCondition(condition: SearchCondition): boolean {
  return (
    condition.text.trim() !== "" ||
    condition.tags.length > 0 ||
    condition.kind !== "all" ||
    condition.period !== "any"
  );
}

/** Where the period starts. It ends today, whichever it is. */
function periodStart(period: Exclude<SearchPeriod, "any">, today: Date): string {
  if (period === "today") {
    return toIsoDate(today);
  }
  if (period === "week") {
    return weekStart(today);
  }
  return toIsoDate(new Date(today.getFullYear(), today.getMonth(), 1));
}

/** What was typed without its `#tag`s: the word looked for in a record. */
export function searchWord(text: string): string {
  return splitTagged(text)
    .filter((segment) => !segment.tag)
    .map((segment) => segment.text)
    .join("")
    .replaceAll(/\s+/gu, " ")
    .trim();
}

/** The tags pressed, then the ones typed. The spelling is kept: core folds it. */
export function searchTags(condition: SearchCondition): string[] {
  const tags: string[] = [];
  for (const tag of [
    ...condition.tags.map((one) => normalizeTag(one)),
    ...parseTags(condition.text),
  ]) {
    if (tag && !tags.some((own) => sameTag(own, tag))) {
      tags.push(tag);
    }
  }
  return tags;
}

export interface SearchArgs {
  query: string;
  tags: string[];
  filter: SearchFilter;
}

/** The arguments of `search_records`. `null` while there is nothing to ask. */
export function searchArgs(condition: SearchCondition, today: Date): SearchArgs | null {
  if (!hasCondition(condition)) {
    return null;
  }
  const { kind, period } = condition;
  return {
    query: searchWord(condition.text),
    tags: searchTags(condition),
    filter: {
      kind: kind === "all" ? null : kind,
      from: period === "any" ? null : periodStart(period, today),
      to: period === "any" ? null : toIsoDate(today),
    },
  };
}

/**
 * The records of the days the words name, when they are a date (`8/3`, `0803`). They are asked
 * for beside the words, not instead of them: a number can also be what was written.
 */
export function dayArgs(condition: SearchCondition, today: Date): SearchArgs | null {
  const args = searchArgs(condition, today);
  // A chosen period has said which days already
  const days = args && condition.period === "any" ? typedDays(args.query, today) : null;
  return args && days ? { ...args, query: "", filter: { ...args.filter, ...days } } : null;
}
