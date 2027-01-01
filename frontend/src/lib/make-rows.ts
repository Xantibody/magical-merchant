/**
 * What can be made, in its one order. Every control that makes something lists these: the word at
 * the foot held, the ＋ of the column at the left, its key. The line is the lowest, nearest the
 * thumb, because it is what the app is opened for.
 */

import { t } from "./i18n";
import type { PickRow } from "./pick";

export interface MakeActions {
  /** A line into Scrawl. On Scrawl itself, its own field. */
  jot: () => void;
  note: () => void;
  codex: () => void;
  template: () => void;
}

export function makeRows(actions: MakeActions): PickRow[] {
  return [
    { id: "template", label: t().make.fromTemplate, run: actions.template },
    { id: "codex", label: t().make.codex, run: actions.codex },
    { id: "note", label: t().make.note, run: actions.note },
    { id: "jot", label: t().make.jot, run: actions.jot },
  ];
}
