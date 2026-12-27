import { createMemo, For } from "solid-js";
import type { JSX } from "@solidjs/web";
import DayHeading from "./DayHeading";
import RecordRow from "./RecordRow";
import { hitId } from "../lib/browse";
import type { SearchHit } from "../lib/commands";

interface RecordDaysProps {
  /** Newest first. */
  hits: SearchHit[];
  onOpen: (hit: SearchHit) => void;
  /** What a record says of itself, where that is more than its title or its words. */
  children?: (hit: SearchHit) => JSX.Element;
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
          <DayHeading date={day().date} today={today} />
          <For each={day().hits} keyed={hitId}>
            {(hit) => (
              <RecordRow kind={hit().kind} onOpen={() => props.onOpen(hit())}>
                {props.children ? props.children(hit()) : hit().title || hit().snippet}
              </RecordRow>
            )}
          </For>
        </section>
      )}
    </For>
  );
}
