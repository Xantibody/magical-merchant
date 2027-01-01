import { createEffect, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import { createSheetPress } from "./SheetPress";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";

/** It stands beside a word, so it is drawn as high as one. */
const CARET_PX = 18;

export interface FootLineProps {
  /** The screen's name. */
  word: string;
  /** Whether the column it calls is up. */
  called: boolean;
  /** What could not be saved or synced, in words. The one state this line marks. */
  fault?: string;
  /** Calls the column at the left, or puts it away. */
  onPress: () => void;
  /** Hands over the element a surface portals its own words or field into, and nothing on unmount. */
  slot?: (slot?: HTMLElement) => void;
  /** How far an on-screen keyboard reaches into the window (`lib/keyboard-inset.ts`). */
  lift?: number;
  /** Everything that can be made from here (`lib/make-rows.ts`): what a held word lists. */
  make: PickRow[];
}

/**
 * The line at the foot: one word at the left edge, saying where you are, and after a short line
 * the few things this screen is for, as marks. Everything else that stood there (the places,
 * today's count, the search, the state) is behind a press on it, so what is on the screen is what
 * was written.
 *
 * A tap calls the column at the left (`SideColumn`), and the ‹ before the word says from where. A
 * held press lists what can be made, so a record is started from anywhere.
 * Scrawl's field stands after the word, because writing there is what the app is opened for.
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

  const label = (): string => [props.word, props.fault].filter(Boolean).join(" · ");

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
        class="foot-place sheet-trigger foot-word foot-word--first"
        aria-label={label()}
        aria-expanded={props.called ? "true" : "false"}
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
        <Icon name="caret-left" size={CARET_PX} aria-hidden="true" />
        {props.word}
      </button>
      <div class="foot-slot" ref={(el) => props.slot?.(el)} />
      {held.view()}
    </div>
  );
}
