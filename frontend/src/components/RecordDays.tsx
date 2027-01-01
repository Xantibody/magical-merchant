import { createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import RecordHeading from "./RecordHeading";
import RecordRow from "./RecordRow";
import TagText from "./TagText";
import type { SearchHit } from "../lib/commands";
import { formatDayLine } from "../lib/day-labels";
import { t } from "../lib/i18n";
import { plainLine } from "../lib/plain-line";
import { kindWord } from "../lib/routes";
import { hitId } from "../lib/search-hits";
import { matchInLabel, splitSnippet } from "../lib/snippet-highlight";
import type { SnippetParts } from "../lib/snippet-highlight";

interface RecordDaysProps {
  /** Newest first (`newestFirst`). */
  hits: SearchHit[];
  /** What a `[[ID]]` in a record is called. */
  noteTitles: ReadonlyMap<string, string>;
  /** The word they were found by, underlined where it stands. */
  word?: string;
  onOpen: (hit: SearchHit) => void;
}

interface Day {
  date: string;
  hits: SearchHit[];
}

function byDay(hits: readonly SearchHit[]): Day[] {
  const days = new Map<string, SearchHit[]>();
  for (const hit of hits) {
    const day = days.get(hit.date);
    if (day) {
      day.push(hit);
    } else {
      days.set(hit.date, [hit]);
    }
  }
  return [...days].map(([date, found]) => ({ date, hits: found }));
}

/** The text whole, with a line under the word: cut there, a link it stands in would not be one. */
function Marked(props: {
  parts: SnippetParts;
  noteTitles: ReadonlyMap<string, string>;
}): JSX.Element {
  const start = (): number => props.parts.before.length;
  return (
    <TagText
      text={props.parts.before + props.parts.match + props.parts.after}
      found={{ start: start(), end: start() + props.parts.match.length }}
      noteTitles={props.noteTitles}
    />
  );
}

function Found(props: {
  hit: SearchHit;
  word: string;
  noteTitles: ReadonlyMap<string, string>;
  onOpen: () => void;
}): JSX.Element {
  /** Scrawl draws a record as it was typed; what Markdown a Note's title has is read. */
  const title = (): string =>
    props.hit.kind === "scrawl" ? props.hit.title : plainLine(props.hit.title);
  const words = (): string => title() || props.hit.snippet || t().notes.untitled;
  const inWords = createMemo(() => matchInLabel(words(), props.word));
  /** Found further down in it, the row would otherwise not say why it is there. */
  const inBody = createMemo(() =>
    props.word && !inWords()
      ? splitSnippet(props.hit.snippet, props.hit.match_start, props.hit.match_len)
      : null,
  );
  return (
    <RecordRow
      side={kindWord(props.hit.kind)}
      onOpen={props.onOpen}
      below={
        <Show when={inBody()}>
          {(parts) => (
            <span class="record-below">
              <Marked parts={parts()} noteTitles={props.noteTitles} />
            </span>
          )}
        </Show>
      }
    >
      <Show when={inWords()} fallback={<TagText text={words()} noteTitles={props.noteTitles} />}>
        {(parts) => <Marked parts={parts()} noteTitles={props.noteTitles} />}
      </Show>
    </RecordRow>
  );
}

/**
 * Records found, under the days they were written on, as Scrawl draws them: what a search found,
 * what points at an open note.
 */
export default function RecordDays(props: RecordDaysProps): JSX.Element {
  const today = new Date();
  const days = createMemo(() => byDay(props.hits));
  return (
    <For each={days()} keyed={(day) => day.date}>
      {(day) => (
        <section class="record-day">
          <RecordHeading words={formatDayLine(day().date, today)} />
          <For each={day().hits} keyed={hitId}>
            {(hit) => (
              <Found
                hit={hit()}
                word={props.word ?? ""}
                noteTitles={props.noteTitles}
                onOpen={() => props.onOpen(hit())}
              />
            )}
          </For>
        </section>
      )}
    </For>
  );
}
