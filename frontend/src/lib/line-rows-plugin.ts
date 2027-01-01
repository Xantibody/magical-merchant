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
}

/** Those rows at the line they are about. The editor's component lists them (MilkdownEditor). */
export interface LineOffer extends LineRows {
  /** The one the arrow keys are on. */
  at: number;
  /** The top and the bottom of the line being typed, in the window. */
  line: { top: number; bottom: number };
}

/**
 * Reads the text of the block before the caret. Rows, when it ends in something they could
 * finish; each writes what it says over what was typed.
 */
export type ReadLine = (before: string, view: EditorView) => LineRows | null;

/** Follows the line being typed: what it could be, and the keys that choose. */
class LineSuggest {
  private readonly view: EditorView;
  private readonly readers: readonly ReadLine[];
  private readonly offer: (offer: LineOffer | null) => void;
  private rows: PickRow[] = [];
  private label = "";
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
        this.rows = found.rows;
        this.label = found.label;
        this.cursor = Math.min(this.cursor, this.rows.length - 1);
        this.tell();
        return;
      }
    }
    this.withdraw();
  }

  /** Intercept the arrows and Enter only while something is offered. */
  handleKey(event: KeyboardEvent): boolean {
    if (this.rows.length === 0) {
      return false;
    }
    if (event.key === "ArrowDown") {
      this.cursor = (this.cursor + 1) % this.rows.length;
      this.tell();
      return true;
    }
    if (event.key === "ArrowUp") {
      this.cursor = (this.cursor - 1 + this.rows.length) % this.rows.length;
      this.tell();
      return true;
    }
    // The Enter that confirms a conversion belongs to the IME. It does not pick a candidate (#102)
    if (event.key === "Enter" && !isImeComposing(event)) {
      this.rows[this.cursor].run();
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
    const { top, bottom } = this.view.coordsAtPos(this.view.state.selection.from);
    this.offer({ label: this.label, rows: this.rows, at: this.cursor, line: { top, bottom } });
  }

  withdraw(): void {
    this.dismissed = false;
    this.rows = [];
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
