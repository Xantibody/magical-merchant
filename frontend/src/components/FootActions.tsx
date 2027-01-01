import { For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootMark, { FootSplit } from "./FootMark";
import HoldButton from "./HoldButton";
import { byEffect } from "../lib/pick";
import type { PickRow } from "../lib/pick";

/** A switch says which way it is turned. What is only done says nothing. */
function pressed(row: PickRow): "true" | "false" | undefined {
  if (row.on === undefined) {
    return undefined;
  }
  return row.on ? "true" : "false";
}

/**
 * A word on the row at the foot, or a mark where a picture says it (`PickRow.icon`). What cannot
 * be taken back is either of them, held (`PickRow.hold`).
 */
export function FootAction(props: { row: PickRow }): JSX.Element {
  const word = (): JSX.Element => (
    <button
      type="button"
      class="foot-word"
      aria-pressed={pressed(props.row)}
      disabled={props.row.disabled}
      onClick={() => props.row.run()}
    >
      {props.row.label}
      <Show when={props.row.aside}>
        {(aside) => (
          <>
            {" "}
            <span class="pick-row-aside">{aside()}</span>
          </>
        )}
      </Show>
    </button>
  );
  return (
    <Show
      when={props.row.hold}
      fallback={
        <Show when={props.row.icon} fallback={word()}>
          {(icon) => (
            <FootMark
              icon={icon()}
              label={props.row.label}
              aside={props.row.aside}
              aria-pressed={pressed(props.row)}
              disabled={props.row.disabled}
              onClick={() => props.row.run()}
            />
          )}
        </Show>
      }
    >
      {(hint) => (
        <HoldButton
          class={props.row.icon ? "foot-mark" : "foot-word"}
          icon={props.row.icon}
          label={props.row.label}
          aside={props.row.aside}
          hint={hint()}
          danger={props.row.tone === "danger"}
          disabled={props.row.disabled}
          onConfirm={() => props.row.run()}
        />
      )}
    </Show>
  );
}

/**
 * What the row at the foot does, after what stands first on it. A short line comes before each
 * part (`byEffect`), so a bin never stands among what cannot hurt. What is seldom asked for
 * (`PickRow.apart`) is alone at the far end, so it is always at one place and never between two
 * that are asked for all day.
 */
export default function FootActions(props: { rows: PickRow[] }): JSX.Element {
  return (
    <>
      <For
        each={byEffect(props.rows.filter((row) => !row.apart))}
        keyed={(part) => part[0]?.does ?? "keeps"}
      >
        {(part) => (
          <>
            <FootSplit />
            <For each={part()} keyed={(row) => row.id}>
              {(row) => <FootAction row={row()} />}
            </For>
          </>
        )}
      </For>
      <Show when={props.rows.find((row) => row.apart)}>
        {(row) => (
          <span class="foot-apart">
            <FootAction row={row()} />
          </span>
        )}
      </Show>
    </>
  );
}
