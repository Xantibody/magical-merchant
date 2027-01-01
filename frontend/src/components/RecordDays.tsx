import { createMemo, For } from "solid-js";
import type { JSX } from "@solidjs/web";
import RecordHeading from "./RecordHeading";
import RecordRow from "./RecordRow";
import TagText from "./TagText";
import type { SearchHit } from "../lib/commands";
import { formatDayLine } from "../lib/day-labels";
import { kindWord } from "../lib/routes";
import { hitId, hitWords } from "../lib/search-hits";

interface RecordDaysProps {
  /** Newest first (`newestFirst`). */
  hits: SearchHit[];
  /** What a `[[ID]]` in a record is called. */
  noteTitles: ReadonlyMap<string, string>;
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

/**
 * Records under the days they were written on, as Scrawl draws them: what points at an open note.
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
              <RecordRow side={kindWord(hit().kind)} onOpen={() => props.onOpen(hit())}>
                <TagText text={hitWords(hit())} noteTitles={props.noteTitles} />
              </RecordRow>
            )}
          </For>
        </section>
      )}
    </For>
  );
}
