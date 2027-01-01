import { createMemo, For, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import PickRows from "./PickRows";
import { byEffect, runAs } from "../lib/pick";
import type { PickRow } from "../lib/pick";

interface ThingSheetProps {
  /** What the sheet is, for a screen reader. */
  label: string;
  /** What it is about, in its own words. Absent while it is still being named. */
  title?: JSX.Element;
  /** What is known of it, under its name: when, its tags. */
  facts?: JSX.Element;
  /** What can be done with it. One with a picture stands at the foot, any other in a row. */
  rows: PickRow[];
  /** Rows of its own before the first: what unfolds in place, a field. */
  children?: JSX.Element;
  /** The way on from what is being typed on it. It leaves the sheet to say when it is done. */
  words?: PickRow[];
  /** How far an on-screen keyboard reaches into the window. */
  lift?: number;
  onClose: () => void;
}

const FIRST = ".foot-sheet-body button:not(:disabled), .foot-sheet > .foot-row button";

/**
 * Everything one thing can be asked, on one sheet: a record, a Note, a Codex, a template, a glyph.
 * They are all built alike — what it is, what is known of it, then what can be done, parted by
 * whether it leaves the thing alone, makes another of it or changes it — so what is learned on one
 * is known on the rest.
 */
export default function ThingSheet(props: ThingSheetProps): JSX.Element {
  let head: HTMLDivElement | undefined;

  // The sheet goes first: what a row does is seen on the page
  const parts = createMemo(() => {
    const rows = props.rows.map((row) =>
      row.stays
        ? row
        : runAs(row, () => {
            props.onClose();
            row.run();
          }),
    );
    return {
      words: byEffect(rows.filter((row) => !row.icon)),
      marks: rows.filter((row) => row.icon),
    };
  });
  // Read once each: every read of a prop would build what it holds again
  const title = createMemo(() => props.title);
  const own = createMemo(() => props.children);

  // Raised by a key, it takes the keys: it is drawn far from what raised it, and Tab from there
  // would go past it. A pointer's focus is left alone, or a field under it would lose its keyboard
  onSettled(() => {
    const had = document.activeElement;
    if (!(had instanceof HTMLButtonElement && had.matches(":focus-visible"))) {
      return;
    }
    const sheet = head?.closest(".foot-sheet");
    sheet?.querySelector<HTMLElement>(FIRST)?.focus();
    return () => {
      const lost = document.activeElement;
      if (had.isConnected && (lost === null || lost === document.body || sheet?.contains(lost))) {
        had.focus();
      }
    };
  });

  return (
    <FootSheet
      label={props.label}
      lift={props.lift}
      words={[...(props.words ?? []), ...parts().marks]}
      onClose={() => props.onClose()}
    >
      <div class="sheet-head" ref={head}>
        <Show when={title()}>
          <h2 class="sheet-title">{title()}</h2>
        </Show>
        {props.facts}
      </div>
      <Show when={own() && parts().words.length === 0}>
        <div class="sheet-part">{own()}</div>
      </Show>
      <For each={parts().words} keyed={(part) => part[0]?.does ?? "keeps"}>
        {(part, at) => (
          <div class="sheet-part">
            {at() === 0 ? own() : undefined}
            <PickRows rows={part()} />
          </div>
        )}
      </For>
    </FootSheet>
  );
}
