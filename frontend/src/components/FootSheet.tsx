import { createMemo, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";

interface FootSheetProps {
  /** Its name for a screen reader: nothing on it says it a second time. */
  label: string;
  onClose: () => void;
  /** What the row at the foot offers after "close". */
  words?: PickRow[];
  /** The row at the foot, where it is a field instead of words. */
  foot?: JSX.Element;
  /** What stands over the rows, up to the top of the window: a list, what a search found. */
  over?: JSX.Element;
  /** The whole width of the window. Without it a wide window's sheet is as wide as its list. */
  full?: boolean;
  /** A press still held is choosing from it: the pointer belongs to the control it came from. */
  held?: boolean;
  /** Up only for as long as a key is held: it is read, and the page under it goes on. */
  glance?: boolean;
  /** How far an on-screen keyboard reaches into the window (`lib/keyboard-inset.ts`). */
  lift?: number;
  children?: JSX.Element;
}

/**
 * What anything called up stands on: the line at the foot, risen as far as what is asked for needs.
 * The page stays where it was under it, dimmed, and a press on it puts the sheet away. Its foot is
 * the foot's own row, so the word that called it is where "close" now is.
 *
 * AIDEV-NOTE: not modal, and it takes no focus: what is typed into under it keeps its caret and a
 * phone its keyboard. AppLayout's one Escape closes it.
 */
export default function FootSheet(props: FootSheetProps): JSX.Element {
  // Read once each: every read of a prop would build what it holds again
  const over = createMemo(() => props.over);
  const rows = createMemo(() => props.children);
  const foot = createMemo(() => props.foot);

  return (
    <div
      class={[
        "foot-sheet-layer",
        {
          "foot-sheet-layer--held": props.held === true || props.glance === true,
        },
      ]}
      style={{ "--keyboard-lift": `${props.lift ?? 0}px` }}
      data-no-gesture
    >
      <Show when={props.glance !== true}>
        {/* Its mousedown keeps the focus where it was: a field under it keeps its keyboard */}
        <div
          class="foot-sheet-veil"
          aria-hidden="true"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => props.onClose()}
        />
      </Show>
      <section
        class={[
          "foot-sheet",
          {
            "foot-sheet--full": props.full === true,
            "foot-sheet--tall": over() !== undefined,
          },
        ]}
        role="dialog"
        aria-label={props.label}
      >
        {over()}
        <Show when={rows()}>
          <div class="foot-sheet-body">{rows()}</div>
        </Show>
        <div class="foot-row">
          <Show
            when={foot()}
            fallback={
              <>
                <button
                  type="button"
                  class="foot-word foot-word--first"
                  onClick={() => props.onClose()}
                >
                  {t().common.close}
                </button>
                <For each={props.words ?? []} keyed={(word) => word.id}>
                  {(word) => (
                    <button
                      type="button"
                      class="foot-word"
                      disabled={word().disabled}
                      onClick={() => word().run()}
                    >
                      {word().label}
                      <Show when={word().aside}>
                        {(aside) => (
                          <>
                            {" "}
                            <span class="pick-row-aside">{aside()}</span>
                          </>
                        )}
                      </Show>
                    </button>
                  )}
                </For>
              </>
            }
          >
            {foot()}
          </Show>
        </div>
      </section>
    </div>
  );
}
