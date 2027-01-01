import type { IconName } from "./icons";

/** One of a few words on a line: one to choose among, or something to do. */
export interface Choice {
  id: string;
  label: string;
  /** Chosen or not. What is only done is neither. */
  on?: boolean;
  disabled?: boolean;
  run: () => void;
}

/**
 * One row to choose from (`components/PickRows.tsx`): a place, something to make, a template, what
 * an open note can be asked. Whatever is listed is listed with the same row, so what can be
 * pressed looks the same wherever it was called from.
 */
export interface PickRow {
  id: string;
  label: string;
  /**
   * The picture that says it, where one is known everywhere (a pencil, a bin). It then stands at
   * the foot of its sheet, side by side with the others; a word stands in a row of its own.
   */
  icon?: IconName;
  /** What it does to the thing its sheet is about. Rows about no one thing leave it out. */
  does?: Effect;
  /** At the far end of the row at the foot, by itself: what is not asked for with the others. */
  apart?: boolean;
  /** Said right after the label, a step quieter: its key, a tag. */
  aside?: string;
  /** The place you are on. */
  here?: boolean;
  /** A switch: said in the column at the right only while it is on. */
  on?: boolean;
  /**
   * The few words it is set to one of. They come out right under it, and only while it is `open`:
   * what `run` does is open it and put it away.
   */
  choices?: Choice[];
  open?: boolean;
  /** Something that failed, or that cannot be taken back. */
  tone?: "danger";
  /**
   * Done only by a press that is held (`components/HoldButton.tsx`), since there is no way back
   * from it. These are the words a press too short is answered with.
   */
  hold?: string;
  disabled?: boolean;
  /** What it does is done on the sheet it is on, which therefore stays (`ThingSheet`). */
  stays?: boolean;
  run: () => void;
}

/** What a press does to a thing, in the order the parts are drawn (`byEffect`). */
const EFFECTS = [
  /** Leaves it as it is: a copy, another way to look at it. */
  "keeps",
  /** Makes another thing of it. */
  "turns",
  /** Is done to the thing itself. */
  "changes",
] as const;

type Effect = (typeof EFFECTS)[number];

/**
 * The rows in the parts they are drawn in, a line between each. What cannot hurt comes first and
 * what the thing would not come back from last, whatever order the rows were given in.
 */
export function byEffect(rows: readonly PickRow[]): PickRow[][] {
  return EFFECTS.map((effect) => rows.filter((row) => (row.does ?? "keeps") === effect)).filter(
    (part) => part.length > 0,
  );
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
