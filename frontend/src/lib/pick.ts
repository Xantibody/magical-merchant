/**
 * One row to choose from (`components/PickRows.tsx`): a place, something to make, a template, what
 * an open note can be asked. Whatever is listed is listed with the same row, so what can be
 * pressed looks the same wherever it was called from.
 */
export interface PickRow {
  id: string;
  label: string;
  /** Said right after the label, a step quieter: its key, a tag. */
  aside?: string;
  /** The place you are on. */
  here?: boolean;
  /** A switch: said in the column at the right only while it is on. */
  on?: boolean;
  /** Something that failed, or that cannot be taken back. */
  tone?: "danger";
  /**
   * Done only by a press that is held (`components/HoldButton.tsx`), since there is no way back
   * from it. These are the words a press too short is answered with.
   */
  hold?: string;
  disabled?: boolean;
  run: () => void;
}

/** The same row, doing `run` instead: a sheet folds itself before the row does its work. */
export function runAs(row: PickRow, run: () => void): PickRow {
  return { ...row, run };
}

/** Where a word carried into the page would land if let go here, and what that does. */
export interface DropTarget {
  label: string;
  /** A box drawn round what it lands on (a row). */
  box?: { left: number; top: number; width: number; height: number };
  /** A line drawn where it would be put (between two blocks of a page). */
  line?: { left: number; top: number; width: number };
  drop: () => void;
}

export type DropAt = (x: number, y: number) => DropTarget | null;
