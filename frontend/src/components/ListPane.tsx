import { onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";

/**
 * The keys that move to the neighbouring row, and their direction. A list is drawn from the top in
 * its own order, so the row below is the next one.
 */
const LIST_STEP_KEYS: Readonly<Record<string, 1 | -1>> = { ArrowUp: -1, ArrowDown: 1 };

interface ListPaneProps {
  /** Called up over the page (a wide window) rather than a page of its own: it takes the keys. */
  called?: boolean;
  /** The id (`data-id`) of the row before or after the open one, or nothing at an end. */
  next: (step: 1 | -1) => string | undefined;
  /**
   * Up or Down moved to the neighboring row. The focus has already moved; the selection follows
   * here, without the press waiting for the save.
   */
  onStep: (id: string) => void;
  children: JSX.Element;
}

/**
 * What a list of the app's own files stands in, the Notes, the Codexes and the templates alike: a
 * page of its own on a phone, called up over the page on a wide window. Its rows are `RecordRow`s.
 */
export default function ListPane(props: ListPaneProps): JSX.Element {
  let listScrollRef: HTMLDivElement | undefined;

  // Called up, it opens on the one you were reading, with the keys on it: up and down go on from
  // there. What had them gets them back
  onSettled(() => {
    if (!props.called) {
      return;
    }
    const had = document.activeElement;
    const row = listScrollRef?.querySelector<HTMLElement>('[aria-current="page"]');
    row?.scrollIntoView({ block: "center" });
    row?.focus({ preventScroll: true });
    return () => {
      const lost = document.activeElement === document.body || document.activeElement === null;
      if (lost && had instanceof HTMLElement && had.isConnected) {
        had.focus({ preventScroll: true });
      }
    };
  });

  /**
   * Up and Down inside the list. It is an action inside the list widget, so it is not on the Cmd
   * table (`SHORTCUTS`) and is taken only inside `.list-scroll`: Up and Down pressed outside the
   * body with nothing selected scroll the page, and that is not taken away.
   * The list has no input field, so no `isTypingTarget` check is needed either.
   *
   * The focus moves first, without awaiting what the step opens. The feel of the press is not
   * delayed until the save finishes. The row's look catches up when the selection changes.
   */
  const onListKeyDown = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) {
      return;
    }
    const step = LIST_STEP_KEYS[e.key];
    if (step === undefined) {
      return;
    }
    // At an end, do nothing. preventDefault is not called either, so it falls to the list scroll
    const next = props.next(step);
    if (next === undefined) {
      return;
    }
    e.preventDefault();
    const row = listScrollRef?.querySelector<HTMLElement>(`[data-id="${CSS.escape(next)}"]`);
    row?.focus();
    row?.scrollIntoView({ block: "nearest" });
    props.onStep(next);
  };

  return (
    <div class="list-pane">
      {/* The keys are taken by the rows inside (button); this only bundles them. Like
          `.detail-body`, a container that claims no role */}
      <div class="list-scroll" ref={listScrollRef} role="presentation" onKeyDown={onListKeyDown}>
        {props.children}
      </div>
    </div>
  );
}
