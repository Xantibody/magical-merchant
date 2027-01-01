import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";

interface RecordRowProps {
  onOpen: () => void;
  /** Its own words: a Note's title, a line of Scrawl. */
  children: JSX.Element;
  /**
   * What is said of it in the column at the right: which kind it is (`kindWord`), where a list
   * holds more than one.
   */
  side?: string;
}

/**
 * A row that opens what it names, where records are listed on a page or a sheet: among the lines of
 * a day, under an open note. What is said of it stands in a column of its own, so it is found at one
 * place whatever the words before it are.
 */
export default function RecordRow(props: RecordRowProps): JSX.Element {
  return (
    <button type="button" class="record" onClick={() => props.onOpen()}>
      <span class="record-words">{props.children}</span>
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
