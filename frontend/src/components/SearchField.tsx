import { createMemo, createSignal, onSettled, Show, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import Choices from "./Choices";
import type { Choice } from "../lib/pick";
import FootMark, { FootSplit, MARK_PX } from "./FootMark";
import FootSheet from "./FootSheet";
import Icon from "./Icon";
import RecordDays from "./RecordDays";
import { typedInvoke } from "../lib/commands";
import type { SearchHit } from "../lib/commands";
import { createDebouncedAccessor } from "../lib/debounce";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/ime";
import { toNoteItems } from "../lib/items";
import type { NoteItem } from "../lib/items";
import { createWide } from "../lib/media";
import { noteTitlesOf } from "../lib/note-link";
import { HIT_ROUTES, MODE_LABELS } from "../lib/routes";
import {
  dayArgs,
  hasCondition,
  SEARCH_CAP,
  SEARCH_KINDS,
  SEARCH_PERIODS,
  searchArgs,
  searchWord,
} from "../lib/search-condition";
import type { SearchCondition, SearchKind, SearchPeriod } from "../lib/search-condition";
import { createSearchHits, newestFirst } from "../lib/search-hits";
import { typesCharacter } from "../lib/shortcuts";
import { sameTag } from "../lib/tags";
import { readUsedTags } from "../lib/used-tags";

interface SearchFieldProps {
  /** The tag that was pressed to get here (`shell.findTag`). It is on from the start. */
  tag?: string;
  /**
   * The notes as a screen read them last, for what a `[[ID]]` in a record found is called. Opened
   * from a screen that reads none, the search reads them itself.
   */
  notes?: NoteItem[];
  /** The one thing a record found does. */
  onOpen: (hit: SearchHit) => void;
  onClose: () => void;
  /** How far an on-screen keyboard reaches in: the field rides on it (`lib/keyboard-inset.ts`). */
  lift?: number;
}

/** A search reads every file, so it waits for the fingers to stop. */
const SEARCH_DEBOUNCE_MS = 200;

const NO_TITLES: ReadonlyMap<string, string> = new Map();

/** As many of the most used tags as fit on a phone's line or two. */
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

/**
 * The search, on the sheet everything called up stands on: ⌘K, `/ 探す`, a letter typed on
 * Scrawl. It opens on what a search can be narrowed to. A word typed or a choice pressed lists
 * what it finds over the page, the newest first, and the only thing a record there does is open.
 * While a word is typed, only the choices that narrow it stay in sight.
 *
 * The page stays mounted underneath, with its caret and its unsaved text, and closing returns to
 * it.
 */
export default function SearchField(props: SearchFieldProps): JSX.Element {
  const wide = createWide();
  const [text, setText] = createSignal("");
  const from = untrack(() => props.tag);
  const [tags, setTags] = createSignal<string[]>(from ? [from] : []);
  const [kind, setKind] = createSignal<SearchKind>("all");
  const [period, setPeriod] = createSignal<SearchPeriod>("any");
  const word = createDebouncedAccessor(text, SEARCH_DEBOUNCE_MS);

  const conditionFor = (typed: string): SearchCondition => ({
    text: typed,
    tags: tags(),
    kind: kind(),
    period: period(),
  });
  const listing = createMemo(() => hasCondition(conditionFor(text())));
  const typing = createMemo(() => text().trim() !== "");
  const hits = createSearchHits(() => findRecords(conditionFor(word())));
  /** Whether what is on screen answers what is in the field. */
  const settled = (): boolean => word() === text() && hits.landed();

  const usedTags = createMemo<string[]>(
    async () => {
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

  const noteTitles = createMemo<ReadonlyMap<string, string>>(
    async () => {
      const { notes } = props;
      try {
        return noteTitlesOf(notes ?? toNoteItems(await typedInvoke("list_notes")));
      } catch {
        // A link stays as it was written, and the record is found all the same
        return NO_TITLES;
      }
    },
    { loadingValue: NO_TITLES },
  );

  let inputRef: HTMLInputElement | undefined;
  let foundRef: HTMLDivElement | undefined;
  const opener = document.activeElement;
  let opening = false;

  // Focus moves inside the keydown that opened it, so that key's character lands in the input. A
  // tag has asked already: a phone's keyboard would only cover what it found
  onSettled(() => {
    if (!from || wide()) {
      inputRef?.focus();
    }
    return () => {
      // After opening a record, the keys belong to that record
      if (!opening && opener instanceof HTMLElement) {
        opener.focus({ preventScroll: true });
      }
    };
  });

  const open = (hit: SearchHit): void => {
    opening = true;
    props.onOpen(hit);
  };

  /** A choice made by hand: a phone's keyboard makes room for what it found. */
  const narrow = (change: () => void): void => {
    change();
    if (wide()) {
      inputRef?.focus();
    } else {
      inputRef?.blur();
    }
  };

  // Pressed again, a choice lets go
  const kinds = createMemo(() =>
    SEARCH_KINDS.map(
      (one): Choice => ({
        id: one,
        label: kindLabel(one),
        on: kind() === one,
        run: () => narrow(() => setKind((own) => (own === one ? "all" : one))),
      }),
    ),
  );
  const periods = createMemo(() =>
    SEARCH_PERIODS.map(
      (one): Choice => ({
        id: one,
        label: periodLabel(one),
        on: period() === one,
        run: () => narrow(() => setPeriod((own) => (own === one ? "any" : one))),
      }),
    ),
  );
  /** The one pressed to get here comes first, whether or not it is among the most used. */
  const offered = createMemo(() =>
    from ? [from, ...usedTags().filter((tag) => !sameTag(tag, from))] : usedTags(),
  );
  const tagWords = createMemo(() =>
    offered().map(
      (tag): Choice => ({
        id: `#${tag}`,
        label: `#${tag}`,
        on: tags().includes(tag),
        run: () =>
          narrow(() =>
            setTags((own) =>
              own.includes(tag) ? own.filter((one) => one !== tag) : [...own, tag],
            ),
          ),
      }),
    ),
  );
  /** What narrows a typed word: "all" and "any time" narrow nothing. */
  const inEffect = createMemo(() =>
    [...kinds(), ...periods(), ...tagWords()].filter(
      ({ id, on }) => on && id !== "all" && id !== "any",
    ),
  );

  /** The field, then the records as drawn: the arrows walk the focus through them. */
  const step = (by: number): void => {
    const rows = [...(foundRef?.querySelectorAll<HTMLElement>(".record") ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = Math.min(at + by, rows.length - 1);
    (rows[next] ?? inputRef)?.focus();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isImeComposing(e)) {
      return;
    }
    const inField = e.target === inputRef;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      step(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Enter" && inField) {
      e.preventDefault();
      // Before the results land, the first row is not what Enter was aimed at
      const [first] = hits.found();
      if (listing() && settled() && first) {
        open(first);
      }
    } else if (e.key === "Backspace" && inField && !text()) {
      setTags((own) => own.slice(0, -1));
    } else if (!inField && typesCharacter(e)) {
      inputRef?.focus();
    }
  };

  return (
    <FootSheet
      label={t().search.label}
      full
      lift={props.lift}
      onClose={() => props.onClose()}
      foot={
        <>
          <FootMark
            icon="x"
            class="foot-mark--out"
            label={t().common.close}
            onClick={() => props.onClose()}
          />
          <FootSplit />
          {/* The glass says what the field is for, so it asks nothing in words */}
          <label class="search-field">
            <Icon name="magnifying-glass" size={MARK_PX} aria-hidden="true" />
            <input
              ref={inputRef}
              type="search"
              class="search-input"
              aria-label={t().search.label}
              value={text()}
              onInput={(e) => setText(e.currentTarget.value)}
              onKeyDown={onKeyDown}
            />
          </label>
        </>
      }
      over={
        listing() ? (
          <div ref={foundRef} class="sheet-found" role="presentation" onKeyDown={onKeyDown}>
            <div class="sheet-found-column">
              <RecordDays
                hits={hits.found()}
                noteTitles={noteTitles()}
                word={searchWord(word())}
                onOpen={open}
              />
              <Show when={hits.found().length >= SEARCH_CAP}>
                <p class="sheet-line">{t().search.capped(SEARCH_CAP)}</p>
              </Show>
              <Show
                when={hits.failed()}
                fallback={
                  <Show when={settled() && hits.found().length === 0}>
                    <p class="sheet-line">{t().search.empty}</p>
                  </Show>
                }
              >
                {(reason) => (
                  <p class="sheet-line" role="alert" data-tone="danger">
                    {t().search.failed(reason())}
                  </p>
                )}
              </Show>
            </div>
          </div>
        ) : undefined
      }
    >
      <Show
        when={typing()}
        fallback={
          <>
            <Choices label={t().search.kind} choices={kinds()} />
            <Choices label={t().search.period} choices={periods()} />
            <Show when={tagWords().length > 0}>
              <Choices label={t().search.tags} choices={tagWords()} />
            </Show>
          </>
        }
      >
        <Show when={inEffect().length > 0}>
          <Choices label={t().search.narrowed} choices={inEffect()} />
        </Show>
      </Show>
    </FootSheet>
  );
}
