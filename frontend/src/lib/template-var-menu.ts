/**
 * The template screen's variable list: which field a variable goes into, the list called by the
 * word at the foot or by typing `{{`, and putting the one picked where the caret was.
 *
 * The fields themselves stay with the screen. This only reads their elements for the caret and
 * hands the new value back, so what a write means (that it counts as an edit) is the screen's
 * to say.
 */

import { createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import { isImeComposing } from "./ime";
import type { PickRow } from "./pick";
import { TEMPLATE_VARS } from "./template-vars";

/** The two fields of the page. A tag takes a variable too, from its own suggestions. */
type VarField = "title" | "body";

interface VarMenuDeps {
  /** The element of a field, where the caret is read and put back. */
  input: (field: VarField) => HTMLInputElement | HTMLTextAreaElement | undefined;
  /** A field's value once a variable has gone into it. */
  write: (field: VarField, value: string) => void;
}

export interface VarMenu {
  /** A field has the caret: what is picked goes there. Before any had it, it goes in the body. */
  touched: (field: VarField) => void;
  opened: Accessor<boolean>;
  /** What can be picked, each with what it becomes (`components/FieldRows.tsx`). */
  rows: Accessor<PickRow[]>;
  /** The row the arrow keys are on. */
  index: Accessor<number>;
  close: () => void;
  /** The word at the foot: opens the list on its first row, or closes it. */
  toggle: () => void;
  /**
   * The keys of an open list, taken before the field sees them. Returns whether the key was the
   * list's.
   */
  keys: (e: KeyboardEvent) => boolean;
  /** The body after an input, with where its caret now stands. */
  bodyTyped: (value: string, caret: number) => void;
}

export function createVarMenu(deps: VarMenuDeps): VarMenu {
  const [field, setField] = createSignal<VarField>("body");
  /** Called by the word at the foot, or by the `{{` that the one picked takes the place of. */
  const [opened, setOpened] = createSignal<"asked" | "typed" | null>(null);
  const [index, setIndex] = createSignal(0);
  /** Where the caret stood right after the `{{` that opened the list. */
  let typedAt = 0;

  const insert = (token: string): void => {
    const target = field();
    const el = deps.input(target);
    if (!el) {
      return;
    }
    const replacing = opened() === "typed" && target === "body";
    setOpened(null);
    const start = replacing ? typedAt - 2 : (el.selectionStart ?? el.value.length);
    const end = replacing ? typedAt : (el.selectionEnd ?? start);
    deps.write(target, `${el.value.slice(0, start)}${token}${el.value.slice(end)}`);

    const caret = start + token.length;
    queueMicrotask(() => {
      el.focus();
      el.setSelectionRange(caret, caret);
    });
  };

  const rows = (): PickRow[] =>
    TEMPLATE_VARS.map((variable) => ({
      id: variable.token,
      label: variable.label(),
      aside: variable.hint(),
      run: () => insert(variable.token),
    }));

  const keys = (e: KeyboardEvent): boolean => {
    if (opened() === null) {
      return false;
    }
    const count = TEMPLATE_VARS.length;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setIndex((at) => (at + step + count) % count);
      return true;
    }
    // The Enter that commits a conversion belongs to the IME (#102)
    if (e.key === "Enter" && !isImeComposing(e)) {
      e.preventDefault();
      rows()[index()]?.run();
      return true;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      setOpened(null);
      return true;
    }
    return false;
  };

  return {
    touched: (next) => setField(next),
    opened: () => opened() !== null,
    rows,
    index,
    close: () => setOpened(null),
    toggle: () => {
      if (opened() !== null) {
        setOpened(null);
        return;
      }
      // The keys are the field's to take, and a list no field holds would have none
      deps.input(field())?.focus();
      setIndex(0);
      setOpened("asked");
    },
    keys,
    bodyTyped: (value, caret) => {
      // `{{` right before the caret opens the list; typing on past it closes it
      if (value.slice(caret - 2, caret) === "{{") {
        typedAt = caret;
        setIndex(0);
        setOpened("typed");
      } else if (opened() === "typed") {
        setOpened(null);
      }
    },
  };
}
