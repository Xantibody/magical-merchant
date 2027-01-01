import { $prose } from "@milkdown/kit/utils";
import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import type { Ctx, MilkdownPlugin } from "@milkdown/kit/ctx";
import { isImeComposing } from "./ime";
import type { PickRow } from "./pick";

/** What a word being typed could be. */
interface LineRows {
  /** What is being chosen, for a screen reader. */
  label: string;
  rows: PickRow[];
  /** How many of the characters before the caret are that word. */
  typed: number;
}

/** Those rows at the word they are about. The editor's component lists them (MilkdownEditor). */
export interface LineOffer extends LineRows {
  /** The one the arrow keys are on. */
  at: number;
  /** Where the word begins, and the top and the bottom of its line, in the window. */
  word: { left: number; top: number; bottom: number };
}

/**
 * Reads the text of the block before the caret. Rows, when it ends in something they could
 * finish; each writes what it says over what was typed.
 */
export type ReadLine = (before: string, view: EditorView) => LineRows | null;

const NOTHING: LineRows = { label: "", rows: [], typed: 0 };

/** Follows the line being typed: what it could be, and the keys that choose. */
class LineSuggest {
  private readonly view: EditorView;
  private readonly readers: readonly ReadLine[];
  private readonly offer: (offer: LineOffer | null) => void;
  private found: LineRows = NOTHING;
  private cursor = 0;
  /** Sent away with Escape. The same word being typed on does not bring them back. */
  private dismissed = false;

  constructor(
    view: EditorView,
    readers: readonly ReadLine[],
    offer: (offer: LineOffer | null) => void,
  ) {
    this.view = view;
    this.readers = readers;
    this.offer = offer;
  }

  update(): void {
    const { state } = this.view;
    const { $from, empty } = state.selection;
    if (
      !empty ||
      !$from.parent.isTextblock ||
      $from.parent.type.spec.code ||
      (state.storedMarks ?? $from.marks()).some((mark) => mark.type.spec.code)
    ) {
      this.withdraw();
      return;
    }
    const before = $from.parent.textBetween(0, $from.parentOffset, "\n", "\n");
    for (const read of this.readers) {
      const found = read(before, this.view);
      if (found && found.rows.length > 0) {
        if (this.dismissed) {
          return;
        }
        this.found = found;
        this.cursor = Math.min(this.cursor, found.rows.length - 1);
        this.tell();
        return;
      }
    }
    this.withdraw();
  }

  /** Intercept the arrows and Enter only while something is offered. */
  handleKey(event: KeyboardEvent): boolean {
    const { rows } = this.found;
    if (rows.length === 0) {
      return false;
    }
    if (event.key === "ArrowDown") {
      this.cursor = (this.cursor + 1) % rows.length;
      this.tell();
      return true;
    }
    if (event.key === "ArrowUp") {
      this.cursor = (this.cursor - 1 + rows.length) % rows.length;
      this.tell();
      return true;
    }
    // The Enter that confirms a conversion belongs to the IME. It does not pick a candidate (#102)
    if (event.key === "Enter" && !isImeComposing(event)) {
      rows[this.cursor].run();
      return true;
    }
    if (event.key === "Escape") {
      // The page's Escape leaves the writing screen: this one only takes the rows away
      event.stopPropagation();
      this.withdraw();
      this.dismissed = true;
      return true;
    }
    return false;
  }

  private tell(): void {
    const caret = this.view.state.selection.from;
    const { top, bottom } = this.view.coordsAtPos(caret);
    const { left } = this.view.coordsAtPos(caret - this.found.typed, 1);
    this.offer({ ...this.found, at: this.cursor, word: { left, top, bottom } });
  }

  withdraw(): void {
    this.dismissed = false;
    this.found = NOTHING;
    this.cursor = 0;
    this.offer(null);
  }
}

/** Offers what the line being typed could be. The first of `readers` that knows it is asked. */
export function createLineRowsPlugin(
  readers: (ctx: Ctx) => readonly ReadLine[],
  offer: (offer: LineOffer | null) => void,
): MilkdownPlugin {
  let suggest: LineSuggest | undefined;
  return $prose(
    (ctx) =>
      new Plugin({
        view(editorView) {
          suggest = new LineSuggest(editorView, readers(ctx), offer);
          return {
            update: () => suggest?.update(),
            destroy: () => {
              suggest?.withdraw();
              suggest = undefined;
            },
          };
        },
        props: {
          handleKeyDown: (_view, event) => suggest?.handleKey(event) ?? false,
        },
      }),
  );
}
