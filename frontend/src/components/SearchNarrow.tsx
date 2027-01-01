import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FieldRows from "./FieldRows";
import Icon from "./Icon";
import { t } from "../lib/i18n";
import type { NarrowBoard } from "../lib/narrow-board";
import type { Narrowing } from "../lib/record-search";

/** It follows a word of 13px, and is less than it. */
const CARET_PX = 12;

interface SearchNarrowProps {
  words: Narrowing[];
  board: NarrowBoard;
}

/**
 * What narrows a search, on one line under its field: each word says what it is, or else what it is
 * set to, and brings what it can be set to on the board a `/` brings.
 */
export default function SearchNarrow(props: SearchNarrowProps): JSX.Element {
  const word = (one: () => Narrowing): JSX.Element => {
    const out = (): boolean => props.board.opened()?.id === one().id;
    return (
      <div class="under-board">
        <button
          type="button"
          class={["sheet-word", { "sheet-word--ask": !one().to }]}
          aria-haspopup="listbox"
          aria-expanded={out() ? "true" : "false"}
          aria-label={one().to && `${one().label} ${one().to}`}
          onClick={() => props.board.toggle(one().id)}
        >
          <span>{one().to ?? one().label}</span>
          <Icon name="caret-down" size={CARET_PX} aria-hidden="true" />
        </button>
        <Show when={out()}>
          <div class="side-narrow-board board">
            <FieldRows label={one().label} rows={props.board.rows()} at={props.board.at()} />
          </div>
        </Show>
      </div>
    );
  };

  return (
    // Its mousedown leaves the caret in the field
    <div role="presentation" onMouseDown={(e) => e.preventDefault()}>
      <Show when={props.board.opened()}>
        {/* A press beside the board puts it away, and opens nothing of what is under it */}
        <div class="side-narrow-veil" aria-hidden="true" onClick={() => props.board.close()} />
      </Show>
      <div class="side-narrow" role="group" aria-label={t().search.narrowed}>
        <For each={props.words} keyed={(one) => one.id}>
          {word}
        </For>
      </div>
    </div>
  );
}
