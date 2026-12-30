import { createSignal, onCleanup, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { MARK_PX } from "./FootMark";
import Icon from "./Icon";
import type { IconName } from "../lib/icons";

/** How long the press has to last. Long enough not to happen by a brush, short enough not to wait. */
const HOLD_MS = 800;

interface HoldButtonProps {
  label: string;
  /** Drawn instead of the label, which then only names it. What a short press is told stays words. */
  icon?: IconName;
  /** Said after the picture: how many it would act on. */
  aside?: string;
  /** What the button asks for while it has not been held: "hold to delete". */
  hint: string;
  onConfirm: () => void;
  class?: string;
  disabled?: boolean;
  /** Drawn in the danger colours (delete). Otherwise the accent fills it. */
  danger?: boolean;
}

/**
 * A button that does its thing only when held (96): the fill grows from the left while it is
 * pressed and the action runs the moment it is full. Letting go early drains it and says how
 * it works. It stands in for a confirmation dialog: the question and the answer are the same
 * hand on the same spot, so nothing opens over the page and the thumb does not travel.
 *
 * The fill is drawn frame by frame from the elapsed time, not by a transition: it is a gauge of
 * the press, not motion, and it has to stop exactly where the finger lifts. Holding Enter or
 * Space does the same from the keyboard.
 */
export default function HoldButton(props: HoldButtonProps): JSX.Element {
  const [progress, setProgress] = createSignal(0);
  /** Said for a moment after a press too short to count. */
  const [told, setTold] = createSignal(false);
  let started = 0;
  let frame = 0;
  let toldTimer: ReturnType<typeof setTimeout> | undefined;

  const stop = (): void => {
    cancelAnimationFrame(frame);
    frame = 0;
  };

  const tick = (now: number): void => {
    // The first frame's own time can be from before the press
    const p = Math.min(1, Math.max(0, now - started) / HOLD_MS);
    setProgress(p);
    if (p >= 1) {
      stop();
      setProgress(0);
      // A tick of the motor where the device has one: the press has gone through
      globalThis.navigator?.vibrate?.(12);
      props.onConfirm();
      return;
    }
    frame = requestAnimationFrame(tick);
  };

  const press = (): void => {
    if (props.disabled || frame) {
      return;
    }
    clearTimeout(toldTimer);
    setTold(false);
    started = performance.now();
    frame = requestAnimationFrame(tick);
  };

  const release = (): void => {
    if (!frame) {
      return;
    }
    stop();
    if (progress() > 0) {
      setTold(true);
      clearTimeout(toldTimer);
      toldTimer = setTimeout(() => setTold(false), 1800);
    }
    setProgress(0);
  };

  onCleanup(() => {
    stop();
    clearTimeout(toldTimer);
  });

  /**
   * The words on it: its name, and how it works once a press too short has been let go. While
   * held it keeps its name; the fill is what speaks then.
   */
  const words = (): string => {
    if (told()) {
      return props.hint;
    }
    return props.icon ? (props.aside ?? "") : props.label;
  };

  return (
    <button
      type="button"
      class={[
        `hold-button long-press ${props.class ?? ""}`,
        { "hold-button--danger": props.danger === true, "hold-button--told": told() },
      ]}
      disabled={props.disabled}
      aria-label={`${props.label} (${props.hint})`}
      title={props.hint}
      onPointerDown={(e) => {
        // A finger held still on a button is the start of a text selection to the WebView
        if (e.pointerType !== "mouse") {
          e.preventDefault();
        }
        press();
      }}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
          e.preventDefault();
          press();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          release();
        }
      }}
      onBlur={release}
    >
      <span class="hold-button-label">
        <Show when={props.icon}>
          {(icon) => <Icon name={icon()} size={MARK_PX} aria-hidden="true" />}
        </Show>
        {words()}
        <span
          class="hold-button-fill"
          aria-hidden="true"
          style={{ transform: `scaleX(${progress()})` }}
        />
      </span>
    </button>
  );
}
