import { createMemo, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootActions from "./FootActions";
import FootMark from "./FootMark";
import { calledFrom } from "../lib/called-from";
import { t } from "../lib/i18n";
import { keepIn, lineRoom, seenThrough } from "../lib/line-room";
import { createWide } from "../lib/media";
import type { PickRow } from "../lib/pick";

interface FootSheetProps {
  /** Its name for a screen reader: nothing on it says it a second time. */
  label: string;
  onClose: () => void;
  /** What its foot offers: words, and marks where a picture says it. */
  words?: PickRow[];
  /** The row at the foot, where it is a field instead of words. */
  foot?: JSX.Element;
  /** What stands over the rows, up to the top of the window: a diagram. */
  over?: JSX.Element;
  /** As wide as a page, for what is read or written on it. Otherwise it is as wide as its rows. */
  full?: boolean;
  /** A press still held is choosing from it: the pointer belongs to the control it came from. */
  held?: boolean;
  /** Up only for as long as a key is held: it is read, and the page under it goes on. */
  glance?: boolean;
  /** How far an on-screen keyboard reaches into the window (`lib/keyboard-inset.ts`). */
  lift?: number;
  children?: JSX.Element;
}

/** Between the board and what it was called from. */
const GAP = 4;

/**
 * What anything called up stands on. A wide window has it as a board beside what was pressed; on a
 * phone it rises from the foot, its × where the word that called it was. The page stays where it
 * was under it, and a press on that puts it away.
 *
 * AIDEV-NOTE: not modal, and it takes no focus: what is typed into under it keeps its caret and a
 * phone its keyboard. AppLayout's one Escape closes it.
 */
export default function FootSheet(props: FootSheetProps): JSX.Element {
  // Read once each: every read of a prop would build what it holds again
  const over = createMemo(() => props.over);
  const rows = createMemo(() => props.children);
  const foot = createMemo(() => props.foot);
  const wide = createWide();
  let board: HTMLElement | undefined;

  // Under what was pressed, or over it where the window ends below. It is as wide as what is on it,
  // so where it can begin is known once it is drawn. foot-sheet.css has where it goes without this
  const spot = calledFrom();
  onSettled(() => {
    if (!board || !spot) {
      return;
    }
    const seen = seenThrough();
    const { up, height } = lineRoom(spot, seen, board.offsetHeight + GAP);
    board.style.setProperty("--board-left", `${keepIn(spot.left, board.offsetWidth, seen)}px`);
    board.style.setProperty("--board-room", `${height - GAP}px`);
    board.style.setProperty("--board-top", up ? "auto" : `${spot.bottom + GAP}px`);
    board.style.setProperty(
      "--board-bottom",
      up ? `${globalThis.innerHeight - spot.top + GAP}px` : "auto",
    );
  });

  /** A board has no ×, as a menu has none: the page is all around it to press. */
  const closes = (): boolean => !wide() || over() !== undefined;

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
        ref={board}
        class={[
          "foot-sheet board",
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
        <Show when={closes() || foot() || props.words?.length}>
          <div class="foot-row">
            <Show
              when={foot()}
              fallback={
                <>
                  <Show when={closes()}>
                    <FootMark
                      icon="x"
                      class="foot-mark--out"
                      label={t().common.close}
                      onClick={() => props.onClose()}
                    />
                  </Show>
                  <FootActions rows={props.words ?? []} />
                </>
              }
            >
              {foot()}
            </Show>
          </div>
        </Show>
      </section>
    </div>
  );
}
