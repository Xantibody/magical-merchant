import { $prose } from "@milkdown/kit/utils";
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { Plugin } from "@milkdown/kit/prose/state";
import type { Selection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { marksOn } from "./text-marks";

/** The selected words, for what they can be made to stand beside (MilkdownEditor). */
export interface MarksOffer {
  on: ReadonlySet<string>;
  /**
   * The end of them that was let go, in the window, where the hand is: on a long line the other end
   * is a long way off.
   */
  end: { left: number; top: number; bottom: number };
  /** That end is the first of them, so what is over it is free and what is under it is selected. */
  upwards: boolean;
}

type Offer = (offer: MarksOffer | null) => void;

/** Follows the selection, and says when it is one to do something with. */
class MarksSuggest {
  private readonly view: EditorView;
  private readonly offer: Offer;
  private offered = false;
  /** The pointer is down in the text: the selection is still being made. */
  private pressing = false;
  /** Sent away with Escape, until other words are selected. */
  private dismissed: Selection | null = null;

  constructor(view: EditorView, offer: Offer) {
    this.view = view;
    this.offer = offer;
    for (const event of ["mouseup", "dragend"]) {
      view.dom.ownerDocument.addEventListener(event, this.release);
    }
  }

  update(): void {
    const { state } = this.view;
    if (this.dismissed && !state.selection.eq(this.dismissed)) {
      this.dismissed = null;
    }
    const on =
      this.pressing || this.dismissed || this.view.composing || !this.view.hasFocus()
        ? null
        : marksOn(state);
    if (!on) {
      this.withdraw();
      return;
    }
    const { head, anchor } = state.selection;
    const upwards = head < anchor;
    const { left, top, bottom } = this.view.coordsAtPos(head, upwards ? 1 : -1);
    this.offered = true;
    this.offer({ on, end: { left, top, bottom }, upwards });
  }

  press(): void {
    this.pressing = true;
    this.withdraw();
  }

  /** A press on words already selected lets go of them, but only once this event is over. */
  private readonly release = (): void => {
    if (!this.pressing) {
      return;
    }
    this.pressing = false;
    requestAnimationFrame(() => {
      if (!this.view.isDestroyed) {
        this.update();
      }
    });
  };

  dismiss(event: KeyboardEvent): boolean {
    if (!this.offered || event.key !== "Escape") {
      return false;
    }
    // The page's Escape leaves the writing screen: this one only takes the marks away
    event.stopPropagation();
    this.dismissed = this.view.state.selection;
    this.withdraw();
    return true;
  }

  private withdraw(): void {
    if (this.offered) {
      this.offered = false;
      this.offer(null);
    }
  }

  destroy(): void {
    this.withdraw();
    for (const event of ["mouseup", "dragend"]) {
      this.view.dom.ownerDocument.removeEventListener(event, this.release);
    }
  }
}

/** Offers what the selected words can be made, once they are selected. */
export function createTextMarksPlugin(offer: Offer): MilkdownPlugin {
  let suggest: MarksSuggest | undefined;
  return $prose(
    () =>
      new Plugin({
        view(editorView) {
          suggest = new MarksSuggest(editorView, offer);
          return {
            update: () => suggest?.update(),
            destroy: () => {
              suggest?.destroy();
              suggest = undefined;
            },
          };
        },
        props: {
          handleKeyDown: (_view, event) => suggest?.dismiss(event) ?? false,
          handleDOMEvents: {
            mousedown: (_view, event) => {
              if (event.button === 0) {
                suggest?.press();
              }
            },
            focus: () => suggest?.update(),
            blur: () => suggest?.update(),
          },
        },
      }),
  );
}
