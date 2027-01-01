/**
 * The board under one of the words that narrow a search: which is out, and the row the keys are
 * on. The caret stays in the field meanwhile, as it does under what a `/` brings. It is drawn by
 * `components/SearchNarrow.tsx`.
 */

import { createMemo, createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import { runAs } from "./pick";
import type { PickRow } from "./pick";
import type { Narrowing } from "./record-search";

export interface NarrowBoard {
  /** The word whose board is out. */
  opened: Accessor<Narrowing | undefined>;
  /** What is on the board. One press is one choice: the board goes with it. */
  rows: Accessor<PickRow[]>;
  /** The row the arrow keys are on, or -1 before they were pressed. */
  at: Accessor<number>;
  toggle: (id: Narrowing["id"]) => void;
  close: () => void;
  /** Takes the keys of the board that is out. Returns whether the key was one of them. */
  keys: (e: KeyboardEvent) => boolean;
}

export function createNarrowBoard(words: Accessor<Narrowing[]>): NarrowBoard {
  const [out, setOut] = createSignal<Narrowing["id"] | null>(null);
  const [at, setAt] = createSignal(-1);
  const opened = createMemo(() => words().find((word) => word.id === out()));

  const close = (): void => {
    setOut(null);
  };
  const rows = createMemo((): PickRow[] =>
    (opened()?.choices ?? []).map((choice) =>
      runAs(choice, () => {
        close();
        choice.run();
      }),
    ),
  );

  return {
    opened,
    rows,
    at,
    toggle: (id) => {
      setAt(-1);
      setOut((own) => (own === id ? null : id));
    },
    close,
    keys: (e) => {
      if (!opened()) {
        return false;
      }
      const count = rows().length;
      if (e.key === "ArrowDown") {
        setAt((own) => (own + 1) % count);
      } else if (e.key === "ArrowUp") {
        setAt((own) => (own > 0 ? own : count) - 1);
      } else if (e.key === "Escape") {
        close();
      } else if (e.key === "Enter" && at() !== -1) {
        rows()[at()]?.run();
      } else {
        return false;
      }
      e.preventDefault();
      return true;
    },
  };
}
