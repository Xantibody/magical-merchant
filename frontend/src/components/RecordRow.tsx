import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { onRowStroke } from "../lib/palm-gestures";

interface RecordRowProps {
  onOpen: () => void;
  /** Calls up what can be done with it, by a stroke to the left. Absent where a list only opens. */
  onAsk?: () => void;
  /** Its own words: a Note's title, a line of Scrawl. */
  children: JSX.Element;
  /** More of it on a line below, a step quieter. */
  below?: JSX.Element;
  /**
   * What is said of it in the column at the right: which kind it is (`kindWord`), where a list
   * holds more than one.
   */
  side?: string;
  /** The one that is open. */
  here?: boolean;
  /** What a list finds the row by. */
  id?: string;
}

/**
 * A row that opens what it names, wherever records are listed: among the lines of a day, in the
 * list of Notes, in what a search found. What is said of it stands in a column of its own, so it
 * is found at one place whatever the words before it are.
 */
export default function RecordRow(props: RecordRowProps): JSX.Element {
  return (
    <button
      type="button"
      class="record"
      data-id={props.id}
      data-swipe={props.onAsk ? "" : undefined}
      ref={onRowStroke(() => props.onAsk?.())}
      aria-current={props.here ? "page" : undefined}
      onClick={() => props.onOpen()}
    >
      <span class="record-words">
        {props.children}
        {props.below}
      </span>
      <Show when={props.side}>
        {(side) => (
          <>
            {/* The space is for whoever hears the row: drawn, the gap is the row's own */}{" "}
            <span class="row-side">{side()}</span>
          </>
        )}
      </Show>
    </button>
  );
}
