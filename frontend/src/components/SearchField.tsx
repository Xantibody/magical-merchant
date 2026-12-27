import { createEffect, createMemo, createSignal, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import GlyphText from "./GlyphText";
import Icon from "./Icon";
import KindDot from "./KindDot";
import type { IconName } from "./Icon";
import { hitId, rowSnippet } from "../lib/browse";
import { typedInvoke } from "../lib/commands";
import type { SearchHit } from "../lib/commands";
import { formatMonthDay } from "../lib/day-labels";
import { createDebouncedAccessor } from "../lib/debounce";
import { createSearchHits } from "../lib/search-hits";
import type { FootPlace } from "../lib/foot-places";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/ime";
import { createWide } from "../lib/media";
import { HIT_ROUTES, MODE_LABELS } from "../lib/routes";
import {
  dayArgs,
  hasCondition,
  RECENT_ROWS,
  SEARCH_CAP,
  SEARCH_KINDS,
  SEARCH_PERIODS,
  searchArgs,
} from "../lib/search-condition";
import type { SearchCondition, SearchKind, SearchPeriod } from "../lib/search-condition";
import { searchRequest } from "../lib/search-scope";
import { matchInLabel, splitSnippet } from "../lib/snippet-highlight";

export interface SearchFieldCommand {
  id: string;
  label: string;
  icon: IconName;
  shortcut: string;
  /** Somewhere to go: listed on the empty field, where the rest answer only a word. */
  place?: boolean;
  run: () => void;
}

interface SearchFieldProps {
  /** What it opens with. A tag pressed somewhere arrives here, or a wish to go somewhere. */
  seed: { tags?: string[]; places?: boolean };
  commands: SearchFieldCommand[];
  /** A phone's empty field: every place, by its name (`lib/foot-places.ts`). */
  places: FootPlace[];
  /** The one thing a result does. */
  onOpen: (hit: SearchHit) => void;
  onClose: () => void;
  /** How far an on-screen keyboard reaches in: the field rides on it (`lib/keyboard-inset.ts`). */
  lift?: number;
}

/** Same as the palette: a search reads every file, so it waits for the fingers to stop. */
const SEARCH_DEBOUNCE_MS = 200;

function kindLabel(kind: SearchKind): string {
  if (kind === "all") {
    return t().common.all;
  }
  return kind === "scrawl" ? t().search.kindScrawl : MODE_LABELS[HIT_ROUTES[kind]];
}

function periodLabel(period: SearchPeriod): string {
  if (period === "today") {
    return t().search.today;
  }
  return period === "week" ? t().search.thisWeek : t().search.yearAgo;
}

/**
 * With nothing asked yet the field shows the newest records, so it can be browsed by hand.
 * Only those rows cross the IPC: the whole list is thousands of records on a year of use.
 */
async function runSearch(condition: SearchCondition): Promise<SearchHit[]> {
  const today = new Date();
  const args = searchArgs(condition, today);
  if (!args) {
    return typedInvoke("recent_records", { limit: RECENT_ROWS });
  }
  const onTheDay = dayArgs(condition, today);
  if (!onTheDay) {
    return typedInvoke("search_records", args);
  }
  // The day first: a number typed here is a date far more often than a word in a record
  const [there, said] = await Promise.all([
    typedInvoke("search_records", onTheDay),
    typedInvoke("search_records", args),
  ]);
  const ids = new Set(there.map((hit) => hitId(hit)));
  return [...there, ...said.filter((hit) => !ids.has(hitId(hit)))];
}

/**
 * What a row says under its title: the surroundings of the match, or else the start of the body.
 * A brief row leaves the body's start out: only the words that answer the search are added.
 */
function HitExcerpt(props: { hit: SearchHit; word: string; brief: boolean }): JSX.Element {
  const label = (): string => props.hit.title || props.hit.snippet;
  const inTitle = createMemo(() => matchInLabel(label(), props.word));
  const inBody = createMemo(() =>
    splitSnippet(props.hit.snippet, props.hit.match_start, props.hit.match_len),
  );
  return (
    <span class="palette-row-text">
      {/* A shortcode the word cuts through stays text on both sides of the mark: the word
          was found in the stored text, and that is what is underlined */}
      <span class="palette-row-label">
        <Show when={inTitle()} fallback={<GlyphText text={label()} />}>
          {(parts) => (
            <>
              <GlyphText text={parts().before} />
              <mark>
                <GlyphText text={parts().match} />
              </mark>
              <GlyphText text={parts().after} />
            </>
          )}
        </Show>
      </span>
      <Show
        when={inBody()}
        fallback={
          <Show when={!props.brief && rowSnippet(props.hit)}>
            {(rest) => <span class="palette-row-snippet">{rest()}</span>}
          </Show>
        }
      >
        {(parts) => (
          <Show when={!inTitle()}>
            <span class="palette-row-snippet">
              {parts().before}
              <mark>{parts().match}</mark>
              {parts().after}
            </span>
          </Show>
        )}
      </Show>
    </span>
  );
}

/** A row that does something rather than opens a record: a command, or a phone's place. */
type ActionRow = Pick<SearchFieldCommand, "id" | "label" | "run"> &
  Partial<Pick<SearchFieldCommand, "icon" | "shortcut">> &
  Pick<FootPlace, "here" | "fault">;

/**
 * The search field: hidden until typing, ⌘K or `/ 探す` calls it, gone again on Esc. It
 * opens on the newest records and the chips; a condition changes the list on its own, and the
 * only thing a result does is open.
 *
 * It floats over the screen rather than replacing the route. A Note being written stays
 * mounted underneath, with its caret and its unsaved text, and Esc returns to it.
 *
 * Commands are not results (ADR 0002's open item): they answer only a bare word, sit apart
 * from the records, and Enter stays on the first record unless the arrows move to them.
 * The empty field lists the places among them, as the way around that needs no key.
 *
 * The field lies at the bottom (the reach), over the keyboard where a phone has one, with the
 * chips over it. What it finds reads from the top as Scrawl does: the places, then the records,
 * newest first. The arrows follow the rows as drawn, so down is the next one.
 *
 * On a phone it is also where the word at the foot leads (`FootLine`), and it says less: the
 * places by name while nothing is asked, then the records in their own words. The kind, the
 * date, the count and the lit row are all still known here; they are not what was looked for.
 */
export default function SearchField(props: SearchFieldProps): JSX.Element {
  const wide = createWide();
  // The seed is only the first value; the field owns the condition from there
  const [text, setText] = createSignal("");
  const [tags, setTags] = createSignal<string[]>(() => props.seed.tags ?? []);
  const [kind, setKind] = createSignal<SearchKind>("all");
  const [period, setPeriod] = createSignal<SearchPeriod | null>(null);
  const [cursor, setCursor] = createSignal<number | null>(null);
  const word = createDebouncedAccessor(text, SEARCH_DEBOUNCE_MS);

  const condition = (): SearchCondition => ({
    text: text(),
    tags: tags(),
    kind: kind(),
    period: period(),
  });
  const listing = (): boolean => hasCondition(condition());

  const hits = createSearchHits(() => {
    const asked = { text: word(), tags: tags(), kind: kind(), period: period() };
    // A phone's empty field lists the places alone, so the newest records are not read for it
    return wide() || hasCondition(asked) ? runSearch(asked) : Promise.resolve([]);
  });
  // An answer stands until the next one lands, and a phone's field just emptied lists none
  const found = (): SearchHit[] => (wide() || listing() ? hits.found() : []);
  /** Whether what is on screen answers what is in the field. A phone's places ask nothing. */
  const settled = (): boolean => word() === text() && (hits.landed() || !(wide() || listing()));

  const searchWord = createMemo(() => searchRequest(word(), [])?.query ?? "");

  const commands = createMemo((): ActionRow[] => {
    const needle = text().trim().toLowerCase();
    if (!listing()) {
      return wide() ? props.commands.filter((command) => command.place) : props.places;
    }
    if (!needle || tags().length > 0 || kind() !== "all" || period()) {
      return [];
    }
    return props.commands.filter((command) => command.label.toLowerCase().includes(needle));
  });

  const rowCount = (): number => commands().length + found().length;
  const firstRecord = (): number => (found().length > 0 ? commands().length : 0);
  const active = createMemo(() => Math.min(cursor() ?? firstRecord(), Math.max(rowCount() - 1, 0)));
  /** Where Enter would land is lit for a hand on the keys; a phone's has none until an arrow. */
  const lit = (index: number): boolean => active() === index && (wide() || cursor() !== null);

  let rootRef: HTMLDivElement | undefined;
  let inputRef: HTMLInputElement | undefined;
  let listRef: HTMLDivElement | undefined;
  const opener = document.activeElement;

  // Focus moves inside the keydown that opened it, so that key's character lands in the input.
  // Called for the places instead, it stays off the input: a phone's keyboard would cover them
  onSettled(() => {
    (props.seed.places ? rootRef : inputRef)?.focus();
    // On a short screen the nearest places are the ones kept in sight
    if (props.seed.places && listRef) {
      listRef.scrollTop = listRef.scrollHeight;
    }
  });

  // Only a row that is lit is followed: a phone's places rest on the foot, the nearest first
  createEffect(
    () => (lit(active()) ? active() : undefined),
    (row) => {
      if (row !== undefined) {
        listRef?.querySelector(`[data-row="${String(row)}"]`)?.scrollIntoView({ block: "nearest" });
      }
    },
  );

  /** Only Esc and the × go back. After opening a record, the keys belong to that record. */
  const dismiss = (): void => {
    props.onClose();
    if (opener instanceof HTMLElement) {
      opener.focus({ preventScroll: true });
    }
  };

  /** Every change of condition sends the choice back to the first record. */
  const narrow = (change: () => void): void => {
    change();
    setCursor(null);
    inputRef?.focus();
  };

  const runRow = (index: number): void => {
    const command = commands()[index];
    if (command) {
      props.onClose();
      command.run();
      return;
    }
    const hit = found()[index - commands().length];
    if (hit) {
      props.onOpen(hit);
    }
  };

  const move = (step: number): void => {
    setCursor(Math.min(Math.max(active() + step, 0), Math.max(rowCount() - 1, 0)));
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    if (isImeComposing(e)) {
      return;
    }
    const last = tags().at(-1);
    const inInput = e.target === inputRef;
    if (e.key === "Escape") {
      e.preventDefault();
      dismiss();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else if (e.key === "Backspace" && inInput && !text() && last !== undefined) {
      e.preventDefault();
      narrow(() => setTags((own) => own.slice(0, -1)));
    } else if (e.key === "Enter" && (inInput || e.target === rootRef)) {
      // The box itself has the focus when a phone lists the places. A button under the focus
      // answers its own Enter
      e.preventDefault();
      // Before the results land, the first row is not what Enter was aimed at. Nor is a place
      // a phone lists without lighting it
      if (settled() && (wide() || listing() || cursor() !== null)) {
        runRow(active());
      }
    }
  };

  /** The pointer must not take the focus: an empty field closes when it loses it. */
  const keepFocus = (e: MouseEvent): void => {
    if (e.target !== inputRef) {
      e.preventDefault();
    }
  };

  /** An empty field left behind would sit over the screen with nothing to say. */
  const onFocusOut = (e: FocusEvent & { currentTarget: HTMLDivElement }): void => {
    const next = e.relatedTarget;
    if (!listing() && !(next instanceof Node && e.currentTarget.contains(next))) {
      props.onClose();
    }
  };

  const countLabel = (): string =>
    found().length >= SEARCH_CAP
      ? t().search.capped(found().length)
      : t().palette.hitCount(found().length);

  return (
    <div
      ref={rootRef}
      class="search"
      role="presentation"
      tabindex={-1}
      style={{ "--keyboard-lift": `${props.lift ?? 0}px` }}
      onMouseDown={keepFocus}
      onKeyDown={onKeyDown}
      onFocusOut={onFocusOut}
    >
      <div class="search-head">
        <div class="search-input-row">
          {/* A phone's way out is a word, where the screen's name was: the thumb is on it */}
          <Show
            when={wide()}
            fallback={
              <button type="button" class="foot-word" onClick={dismiss}>
                {t().search.close}
              </button>
            }
          >
            <Icon name="magnifying-glass" size={16} />
          </Show>
          <input
            ref={inputRef}
            type="search"
            class="search-input"
            placeholder={t().search.placeholder}
            aria-label={t().search.placeholder}
            value={text()}
            onInput={(e) => {
              setText(e.currentTarget.value);
              setCursor(null);
            }}
          />
          <For each={tags()}>
            {(tag) => (
              <button
                type="button"
                class="tag-chip tag-chip--active search-tag"
                title={t().palette.removeScope}
                aria-label={`${t().palette.scopeTag(tag)} · ${t().palette.removeScope}`}
                onClick={() => narrow(() => setTags((own) => own.filter((one) => one !== tag)))}
              >
                #{tag}
                <Icon name="x" size={11} />
              </button>
            )}
          </For>
          <Show when={wide()}>
            <Show when={listing() && settled() && !hits.failed()}>
              <span class="palette-count">{countLabel()}</span>
            </Show>
            <button
              type="button"
              class="icon-button"
              title={t().search.close}
              aria-label={t().search.close}
              onClick={dismiss}
            >
              <Icon name="x" size={14} />
            </button>
          </Show>
        </div>

        {/* On a phone they come with the search they narrow */}
        <Show when={wide() || listing()}>
          <div class="search-chips">
            <div class="search-chip-group" role="group" aria-label={t().browse.kind}>
              <For each={SEARCH_KINDS}>
                {(one) => (
                  <button
                    type="button"
                    class="search-chip"
                    aria-pressed={kind() === one ? "true" : "false"}
                    onClick={() => narrow(() => setKind(one))}
                  >
                    {kindLabel(one)}
                  </button>
                )}
              </For>
            </div>
            <span class="search-chip-rule" aria-hidden="true" />
            <div class="search-chip-group" role="group" aria-label={t().browse.period}>
              <For each={SEARCH_PERIODS}>
                {(one) => (
                  <button
                    type="button"
                    class="search-chip"
                    aria-pressed={period() === one ? "true" : "false"}
                    onClick={() => narrow(() => setPeriod((own) => (own === one ? null : one)))}
                  >
                    {periodLabel(one)}
                  </button>
                )}
              </For>
            </div>
          </div>
        </Show>
      </div>

      {/* Rows in reading order, drawn from the top: each section is its name over its rows */}
      <div ref={listRef} class="search-results">
        <div class="search-column">
          <Show when={commands().length > 0}>
            <section class="search-section">
              <Show when={wide()}>
                <div class="palette-section">
                  {listing() ? t().palette.commands : t().search.places}
                </div>
              </Show>
              <For each={commands()} keyed={(command) => command.id}>
                {(command, i) => (
                  <button
                    type="button"
                    class={[
                      "palette-row palette-row--action",
                      {
                        "palette-row--active": lit(i()),
                        "palette-row--place": !listing(),
                        "palette-row--fault": command().fault === true,
                      },
                    ]}
                    data-row={i()}
                    aria-current={command().here ? "page" : undefined}
                    onClick={() => runRow(i())}
                  >
                    <Show when={wide() && command().icon}>
                      {(icon) => <Icon name={icon()} size={16} />}
                    </Show>
                    <span class="palette-row-text">
                      <span class="palette-row-label">{command().label}</span>
                    </span>
                    <Show when={wide()}>
                      <span class="palette-row-meta">{command().shortcut}</span>
                    </Show>
                  </button>
                )}
              </For>
            </section>
          </Show>
          <Show when={found().length > 0}>
            <section class="search-section">
              <Show when={wide() && commands().length > 0}>
                <div class="palette-section">{t().search.records}</div>
              </Show>
              <For each={found()}>
                {(hit, i) => {
                  const row = (): number => commands().length + i();
                  return (
                    <button
                      type="button"
                      class={["palette-row", { "palette-row--active": lit(row()) }]}
                      data-row={row()}
                      data-hit={hitId(hit)}
                      onClick={() => runRow(row())}
                    >
                      <Show when={wide()}>
                        <KindDot kind={hit.kind} />
                      </Show>
                      <HitExcerpt hit={hit} word={searchWord()} brief={!wide()} />
                      <Show when={wide()}>
                        <span class="palette-row-meta">{formatMonthDay(hit.date)}</span>
                        <Show when={lit(row())}>
                          <span class="palette-row-enter">↩ {t().palette.hintOpen}</span>
                        </Show>
                      </Show>
                    </button>
                  );
                }}
              </For>
            </section>
          </Show>
          <Show
            when={hits.failed()}
            fallback={
              <Show when={listing() && settled() && rowCount() === 0}>
                <p class="search-empty">{t().search.empty}</p>
              </Show>
            }
          >
            {(reason) => (
              <p class="search-empty" role="alert">
                {t().search.failed(reason())}
              </p>
            )}
          </Show>
        </div>
      </div>
    </div>
  );
}
