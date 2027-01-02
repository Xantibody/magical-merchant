/**
 * What is asked of a search and what it found: a word, and what narrows it (`search-condition.ts`).
 * It is drawn by the column at the left (`components/SideColumn.tsx`).
 */

import { createEffect, createMemo, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import { typedInvoke } from "./commands";
import type { SearchHit } from "./commands";
import { createDebouncedAccessor } from "./debounce";
import { t } from "./i18n";
import type { Choice } from "./pick";
import { HIT_ROUTES, MODE_LABELS } from "./routes";
import {
  dayArgs,
  hasCondition,
  SEARCH_KINDS,
  SEARCH_PERIODS,
  searchArgs,
  searchTags,
  searchWord,
} from "./search-condition";
import type { SearchCondition, SearchKind, SearchPeriod } from "./search-condition";
import { createSearchHits, foundNotes, newestFirst } from "./search-hits";
import type { FoundNote } from "./search-hits";
import { sameTag } from "./tags";
import { readUsedTags } from "./used-tags";

/** A search reads every file, so it waits for the fingers to stop. */
const SEARCH_DEBOUNCE_MS = 200;

/** As many of the most used tags as stand on a line or two. */
const TAGS_OFFERED = 6;

function kindLabel(kind: SearchKind): string {
  return kind === "all" ? t().common.all : MODE_LABELS[HIT_ROUTES[kind]];
}

function periodLabel(period: SearchPeriod): string {
  switch (period) {
    case "today": {
      return t().search.today;
    }
    case "week": {
      return t().search.thisWeek;
    }
    case "month": {
      return t().search.thisMonth;
    }
    default: {
      return t().search.anytime;
    }
  }
}

async function findRecords(condition: SearchCondition): Promise<SearchHit[]> {
  const today = new Date();
  const asked = [searchArgs(condition, today), dayArgs(condition, today)];
  const answers = await Promise.all(
    asked.filter((args) => args !== null).map((args) => typedInvoke("search_records", args)),
  );
  return newestFirst(answers.flat());
}

/** One of the words a search is narrowed by, and what it can be set to. */
export interface Narrowing {
  id: "kind" | "period" | "tags";
  label: string;
  choices: Choice[];
  /** What it is set to, where it narrows anything: "all" and "any time" do not. */
  to?: string;
}

export interface RecordSearch {
  /** What is in the field. */
  text: Accessor<string>;
  type: (text: string) => void;
  /** Whether anything is asked at all. Nothing asked, nothing is found. */
  asked: Accessor<boolean>;
  /** The word what was found was found by. */
  word: Accessor<string>;
  found: Accessor<SearchHit[]>;
  /** Every tag it was found by, pressed or typed. */
  foundBy: Accessor<string[]>;
  /** The Notes and Codexes among it, where a tag gathers them: what a map of them is made of. */
  gathered: Accessor<FoundNote[]>;
  failed: Accessor<string | undefined>;
  /** Whether what was found answers what is in the field. */
  settled: Accessor<boolean>;
  /** What it can be narrowed by. The tags are there once one is in use. */
  narrowing: Accessor<Narrowing[]>;
  dropLastTag: () => void;
  /** Asks nothing any more. */
  clear: () => void;
}

interface RecordSearchDeps {
  /** The tag that was pressed to get here (`shell.findTag`). It is on from the start. */
  tag: Accessor<string | undefined>;
  /** Whether the tags in use are wanted: they are counted over every record. */
  offers: Accessor<boolean>;
  /** A choice was made by hand. */
  onChoice: () => void;
}

export function createRecordSearch(deps: RecordSearchDeps): RecordSearch {
  const [text, setText] = createSignal("");
  const [on, setOn] = createSignal<string[]>([]);
  const [kind, setKind] = createSignal<SearchKind>("all");
  const [period, setPeriod] = createSignal<SearchPeriod>("any");
  const word = createDebouncedAccessor(text, SEARCH_DEBOUNCE_MS);

  createEffect(deps.tag, (tag) => {
    if (tag !== undefined) {
      setOn([tag]);
    }
  });

  const conditionFor = (typed: string): SearchCondition => ({
    text: typed,
    tags: on(),
    kind: kind(),
    period: period(),
  });
  const hits = createSearchHits(() => findRecords(conditionFor(word())));
  const asked = createMemo(() => hasCondition(conditionFor(text())));
  const foundBy = createMemo(() => searchTags(conditionFor(word())));
  const gathered = createMemo(() => (foundBy().length > 0 ? foundNotes(hits.found()) : []));

  /** Once read they stay: the one that is on is among them when the keys have left the field. */
  const wanted = createMemo<boolean>((was) => was === true || deps.offers() || asked());
  const usedTags = createMemo<string[]>(
    async () => {
      if (!wanted()) {
        return [];
      }
      try {
        const used = await readUsedTags();
        return used.slice(0, TAGS_OFFERED).map(({ tag }) => tag);
      } catch {
        // A tag can still be typed; the search itself says why it does not run
        return [];
      }
    },
    { loadingValue: [] },
  );

  const choose = (change: () => void) => (): void => {
    change();
    deps.onChoice();
  };

  // Pressed again, a choice lets go
  const kinds = createMemo(() =>
    SEARCH_KINDS.map(
      (one): Choice => ({
        id: one,
        label: kindLabel(one),
        on: kind() === one,
        run: choose(() => setKind((own) => (own === one ? "all" : one))),
      }),
    ),
  );
  const periods = createMemo(() =>
    SEARCH_PERIODS.map(
      (one): Choice => ({
        id: one,
        label: periodLabel(one),
        on: period() === one,
        run: choose(() => setPeriod((own) => (own === one ? "any" : one))),
      }),
    ),
  );
  /** The one pressed to get here comes first, whether or not it is among the most used. */
  const offered = createMemo(() => {
    const from = deps.tag();
    return from ? [from, ...usedTags().filter((tag) => !sameTag(tag, from))] : usedTags();
  });
  const tags = createMemo(() =>
    offered().map(
      (tag): Choice => ({
        id: `#${tag}`,
        label: `#${tag}`,
        on: on().includes(tag),
        run: choose(() =>
          setOn((own) => (own.includes(tag) ? own.filter((one) => one !== tag) : [...own, tag])),
        ),
      }),
    ),
  );

  const narrowing = createMemo(() => {
    const words: Narrowing[] = [
      {
        id: "kind",
        label: t().search.kind,
        choices: kinds(),
        to: kind() === "all" ? undefined : kindLabel(kind()),
      },
      {
        id: "period",
        label: t().search.period,
        choices: periods(),
        to: period() === "any" ? undefined : periodLabel(period()),
      },
      {
        id: "tags",
        label: t().search.tags,
        choices: tags(),
        to:
          on()
            .map((tag) => `#${tag}`)
            .join(" ") || undefined,
      },
    ];
    return words.filter(({ choices }) => choices.length > 0);
  });

  return {
    text,
    type: setText,
    asked,
    word: () => searchWord(word()),
    found: hits.found,
    foundBy,
    gathered,
    failed: hits.failed,
    settled: () => word() === text() && hits.landed(),
    narrowing,
    dropLastTag: () => setOn((own) => own.slice(0, -1)),
    clear: () => {
      setText("");
      setOn([]);
      setKind("all");
      setPeriod("any");
    },
  };
}
