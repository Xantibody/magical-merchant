import { For } from "solid-js";
import type { JSX } from "@solidjs/web";

/** One of a few words on a line: one to choose among, or something to do. */
export interface Choice {
  id: string;
  label: string;
  /** Chosen or not. What is only done is neither. */
  on?: boolean;
  disabled?: boolean;
  run: () => void;
}

/**
 * A line of words on a sheet, the chosen one bold: what a search is narrowed to, the theme, what
 * can be done to a table's row. It stays up when one is pressed, so the next can be tried.
 */
export default function Choices(props: { label: string; choices: Choice[] }): JSX.Element {
  return (
    <div class="sheet-words" role="group" aria-label={props.label}>
      <For each={props.choices} keyed={(choice) => choice.id}>
        {(choice) => (
          <button
            type="button"
            class="sheet-word"
            aria-pressed={choice().on === undefined ? undefined : `${choice().on === true}`}
            disabled={choice().disabled}
            onClick={() => choice().run()}
          >
            {choice().label}
          </button>
        )}
      </For>
    </div>
  );
}
