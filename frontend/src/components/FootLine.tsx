import { createEffect, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { createSheetPress } from "./SheetPress";
import { t } from "../lib/i18n";
import type { DropAt, PickRow } from "../lib/pick";

export interface FootLineProps {
  /** The screen's name. */
  word: string;
  /** On a level (a note, a Settings page) the word is the way out of it. */
  out: boolean;
  /** What could not be saved or synced, in words. The one state this line marks. */
  fault?: string;
  /** Out of the level, or else everywhere else. */
  onPress: () => void;
  /** Hands over the element a surface portals its own words or field into, and nothing on unmount. */
  slot?: (slot?: HTMLElement) => void;
  /** How far an on-screen keyboard reaches into the window (`lib/keyboard-inset.ts`). */
  lift?: number;
  /** Everything that can be made from here (`lib/make-rows.ts`): what a held word lists. */
  make: PickRow[];
  /** A list says "make" beside its name, and where the word lands when it is carried. */
  makeWord?: { dropAt: DropAt | null };
}

/**
 * The line at the foot: one word at the left edge, saying where you are, and after it the few
 * things this screen is for. Everything else that stood there (the places, today's count, the
 * search, the state) is behind a press on it, so what is on the screen is what was written.
 *
 * A tap raises the places (`FootSheet`); on a phone's level it goes one back instead, and says so
 * with its ‹. A held press lists what can be made, so a record is started from anywhere. Scrawl's
 * field stands after the word, because writing there is what the app is opened for.
 *
 * The shell mounts it (AppLayout), not each surface, so the word keeps its place from one
 * screen to the next.
 */
export default function FootLine(props: FootLineProps): JSX.Element {
  // A tap is still a tap, so the sheet waits for the press to stay still a moment
  const held = createSheetPress({
    rows: () => props.make,
    label: () => t().make.word,
    holdMs: 320,
  });
  // The word whose only job is to list: pressed, the sheet is up, and the same press may go on to
  // choose from it, or carry the word past it onto a note
  const make = createSheetPress({
    rows: () => props.make,
    label: () => t().make.word,
    holdMs: 0,
    carry: () => {
      const dropAt = props.makeWord?.dropAt;
      return dropAt ? { label: t().reach.carryMake, targetAt: dropAt } : null;
    },
  });

  const label = (): string =>
    [props.out ? t().common.back : undefined, props.word, props.fault].filter(Boolean).join(" · ");

  onSettled(() => () => props.slot?.());

  /**
   * How high the line reaches over the window's foot, for whatever must stand clear above it: a
   * toast lands over a five-line draft otherwise. Measured, not reckoned, since the field grows
   * line by line and rides the keyboard (palm.css reads `--dock-top`).
   */
  let line: HTMLDivElement | undefined;
  const root = document.documentElement;
  const measure = (): void => {
    const app = line?.closest(".app");
    if (!line || !app) {
      return;
    }
    const reach = app.getBoundingClientRect().bottom - line.getBoundingClientRect().top;
    root.style.setProperty("--dock-top", `${Math.round(reach)}px`);
  };
  onSettled(() => {
    const watch = new ResizeObserver(measure);
    if (line) {
      watch.observe(line);
    }
    return () => {
      watch.disconnect();
      root.style.removeProperty("--dock-top");
    };
  });
  createEffect(
    () => props.lift,
    () => {
      queueMicrotask(measure);
    },
    { defer: true },
  );

  return (
    <div
      ref={line}
      class="foot-line foot-row"
      style={{ "--keyboard-lift": `${props.lift ?? 0}px` }}
    >
      <button
        type="button"
        class="foot-word foot-word--first foot-place sheet-trigger"
        aria-label={label()}
        aria-haspopup={props.out ? undefined : "dialog"}
        {...held.handlers}
        onClick={() => {
          if (held.shouldClick()) {
            props.onPress();
          }
        }}
      >
        <Show when={props.fault}>
          <span class="foot-fault" aria-hidden="true" />
        </Show>
        {props.out ? `‹ ${props.word}` : props.word}
      </button>
      <Show when={props.makeWord}>
        <button
          type="button"
          class="foot-word sheet-trigger"
          aria-haspopup="dialog"
          data-no-gesture
          {...make.handlers}
          onClick={(e) => {
            // The press itself raised the sheet; the click after it is not a second thing. A
            // keyboard's click had no press before it
            if (make.shouldClick()) {
              make.stand(e.currentTarget);
            }
          }}
        >
          {t().make.word}
        </button>
      </Show>
      <div class="foot-slot" ref={(el) => props.slot?.(el)} />
      {held.view()}
      {make.view()}
    </div>
  );
}
