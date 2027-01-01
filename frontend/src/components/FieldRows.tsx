import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { PickRow } from "../lib/pick";

interface FieldRowsProps {
  /** What is being chosen, for a screen reader. */
  label: string;
  rows: PickRow[];
  /** The row the arrow keys are on. */
  at: number;
}

/**
 * What a word being typed could be (a tag, a `/` command, a template's variable), over the field's
 * own row, and what a search can be narrowed to. The field keeps the focus and the keys: it moves
 * `at` and takes the Enter, and a press here must not take the caret from it.
 */
export default function FieldRows(props: FieldRowsProps): JSX.Element {
  return (
    <div class="field-rows" role="listbox" aria-label={props.label}>
      <For each={props.rows} keyed={(row) => row.id}>
        {(row, i) => (
          <button
            type="button"
            role="option"
            aria-selected={props.at === i() ? "true" : "false"}
            aria-checked={row().on === undefined ? undefined : `${row().on === true}`}
            tabindex={-1}
            class={["pick-row", { "pick-row--under": props.at === i() }]}
            onMouseDown={(e) => {
              e.preventDefault();
              row().run();
            }}
          >
            {row().label}
            <Show when={row().aside}>
              {(aside) => (
                <>
                  {" "}
                  <span class="pick-row-aside">{aside()}</span>
                </>
              )}
            </Show>
          </button>
        )}
      </For>
    </div>
  );
}
