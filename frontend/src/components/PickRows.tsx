import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Choices from "./Choices";
import HoldButton from "./HoldButton";
import Under from "./Under";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";

interface PickRowsProps {
  /** In the order they are drawn, top to bottom. */
  rows: PickRow[];
  /** The row a press that has not been let go yet is over (`SheetPress.tsx`). */
  under?: string;
}

/**
 * The rows of a sheet: a word at the left edge each. What belongs to a word (its key, its date)
 * follows it, a step quieter; that a switch is on stands in the column at the right, where a list
 * says which kind a record is. The few words a row is set to one of come out under it.
 *
 * The rows are made anew whenever a word among them changes (a save landing), so each is followed
 * by its id: a press begun on one still ends on it.
 */
export default function PickRows(props: PickRowsProps): JSX.Element {
  return (
    <For each={props.rows} keyed={(row) => row.id}>
      {(row) => (
        <>
          <Show
            when={row().hold}
            fallback={
              <button
                type="button"
                class={["pick-row", { "pick-row--under": props.under === row().id }]}
                data-pick={row().id}
                data-tone={row().tone}
                disabled={row().disabled}
                aria-current={row().here ? "page" : undefined}
                aria-pressed={row().on === undefined ? undefined : `${row().on === true}`}
                aria-expanded={row().choices ? `${row().open === true}` : undefined}
                onClick={() => row().run()}
              >
                {row().label}
                {/* The space is for whoever hears the row: drawn, the gap is the row's own */}
                <Show when={row().open ? undefined : row().aside}>
                  {(aside) => (
                    <>
                      {" "}
                      <span class="pick-row-aside">{aside()}</span>
                    </>
                  )}
                </Show>
                <Show when={row().on}>
                  {" "}
                  <span class="row-side">{t().common.on}</span>
                </Show>
              </button>
            }
          >
            {(hint) => (
              <HoldButton
                class="pick-row"
                label={row().label}
                hint={hint()}
                danger={row().tone === "danger"}
                onConfirm={() => row().run()}
              />
            )}
          </Show>
          <Show when={row().open ? row().choices : undefined}>
            {(choices) => (
              <Under>
                <Choices label={row().label} choices={choices()} />
              </Under>
            )}
          </Show>
        </>
      )}
    </For>
  );
}
