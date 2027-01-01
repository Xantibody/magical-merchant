import type { PickRow } from "./pick";

/** One of a screen's own files, as the column at the left lists it: its name and nothing more. */
export interface SideRow {
  id: string;
  label: string;
  /** The few words said of it at the right: that it is not saved yet. */
  side?: string;
  /** The one on the page. */
  here: boolean;
  open: () => void;
  /** Calls up what can be done with it: a stroke to the left on the row. */
  ask?: () => void;
  /** "Make" was carried onto it and let go. */
  append?: () => void;
}

/**
 * What the screen on show has in the column (`components/SideColumn.tsx`). The screen hands it to
 * the shell, since what a press does to its selection is its own. A screen with no files of its
 * own hands over nothing, and the column lists the Notes.
 */
export interface SideList {
  rows: SideRow[];
  /** What can be made here and nowhere else, before what can be made anywhere. */
  make?: PickRow[];
}

/** Whether `target` is in the column: its keys, and a pointer over it, are its own. */
export function inSideColumn(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("[data-slot='sidebar']") !== null;
}
