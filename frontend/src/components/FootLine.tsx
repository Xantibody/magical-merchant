import { createEffect, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { createRingPress } from "./Ring";
import { t } from "../lib/i18n";
import type { RingChoice } from "../lib/ring";

export interface FootLineProps {
  /** The screen's name. */
  word: string;
  /** On a level (a note, a Settings page) the word is the way out of it. */
  out: boolean;
  /** What could not be saved or synced, in words. The one state this line marks. */
  fault?: string;
  /** Whether a wide window's board of places stands open over the word. */
  open?: boolean;
  /**
   * Out of the level, or else everywhere else: a phone's list and search (`SearchField`), a wide
   * window's board, which takes the word as its trigger.
   */
  onPress: (word: HTMLElement) => void;
  /** Hands over the element a surface portals its own field into, and nothing on unmount. */
  slot?: (slot?: HTMLElement) => void;
  /** How far an on-screen keyboard reaches into the window (`lib/keyboard-inset.ts`). */
  lift?: number;
  /** What a held word blooms: everything the app can start from here (`lib/ring.ts`). */
  choices: RingChoice[];
}

/**
 * The line at the foot: one word, saying where you are. Everything else that stood there (the
 * places, today's count, the search, the state, a way back) is behind a press on it, so what is
 * on the screen is what was written.
 *
 * A tap lists the places and the search; on a phone's level it goes one back instead, and says so
 * with its ‹. A held press is the ring, so a record is started from anywhere without a list first.
 * On a phone Scrawl's field stands after the word, because writing there is what the app is opened
 * for; a wide window's Scrawl has its field in the page, and the word stands alone.
 *
 * The shell mounts it (AppLayout), not each surface, so the word keeps its place from one
 * screen to the next.
 */
export default function FootLine(props: FootLineProps): JSX.Element {
  // A tap is still a tap, so the ring waits for the press to stay still a moment
  const ring = createRingPress({ choices: () => props.choices, holdMs: 320 });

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
    <div ref={line} class="foot-line" style={{ "--keyboard-lift": `${props.lift ?? 0}px` }}>
      <button
        type="button"
        class="foot-word ring-trigger"
        aria-label={label()}
        aria-expanded={props.open === undefined ? undefined : `${props.open}`}
        {...ring.handlers}
        onClick={(e) => {
          if (ring.shouldClick()) {
            props.onPress(e.currentTarget);
          }
        }}
      >
        <Show when={props.fault}>
          <span class="foot-fault" aria-hidden="true" />
        </Show>
        {props.out ? `‹ ${props.word}` : props.word}
      </button>
      <div class="foot-slot" ref={(el) => props.slot?.(el)} />
      {ring.view()}
    </div>
  );
}
