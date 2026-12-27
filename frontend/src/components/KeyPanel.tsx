import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { KeyRow } from "../lib/key-rows";

interface KeyPanelProps {
  /** The rows, in the groups a line parts (`lib/key-rows.ts`). */
  groups: KeyRow[][];
}

/**
 * A board of what can be done from here: a name on the left, its key on the right. It stands only
 * while it is asked for (the word at a wide window's foot pressed, or ⌘ held), so it can say
 * everything in full words where a bar that is always there had to make do with marks.
 *
 * The rows are made anew whenever a word on the board changes (a save landing), so each is
 * followed by its id: a press begun on one still ends on it.
 */
export default function KeyPanel(props: KeyPanelProps): JSX.Element {
  return (
    <div class="popover key-panel">
      <For each={props.groups} keyed={(group) => group[0]?.id}>
        {(group) => (
          <div class="key-panel-group">
            <For each={group()} keyed={(row) => row.id}>
              {(row) => (
                <button
                  type="button"
                  class="key-panel-row"
                  data-tone={row().tone}
                  aria-current={row().here ? "page" : undefined}
                  onClick={() => row().run()}
                >
                  {row().label}
                  <Show when={row().key}>
                    <kbd class="key-panel-key">{row().key}</kbd>
                  </Show>
                </button>
              )}
            </For>
          </div>
        )}
      </For>
    </div>
  );
}
