import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { HitKind } from "../lib/commands";
import { HIT_ROUTES, MODE_LABELS } from "../lib/routes";

interface RecordRowProps {
  kind: HitKind;
  onOpen: () => void;
  /** Its own words: a Note's title, a line of Scrawl. */
  children: JSX.Element;
  /** More of it on a line below, a step quieter. */
  below?: JSX.Element;
}

/**
 * A record to be opened, among the lines of a day or among what a search found. Which kind it is
 * is said right after its words and a step quieter; a line of Scrawl is what a list is made of,
 * so it says nothing.
 */
export default function RecordRow(props: RecordRowProps): JSX.Element {
  return (
    <button type="button" class="record" onClick={() => props.onOpen()}>
      {props.children}
      <Show when={props.kind !== "scrawl"}>
        {" "}
        <span class="record-kind">{MODE_LABELS[HIT_ROUTES[props.kind]]}</span>
      </Show>
      {props.below}
    </button>
  );
}
