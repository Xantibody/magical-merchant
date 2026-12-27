import { createEffect, Show } from "solid-js";
import type { JSX } from "@solidjs/web";

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /**
   * The button that opened this. A press on it does not count as "outside":
   * closing first would let the click right after reopen it, and the same
   * button could never fold it.
   */
  trigger?: () => HTMLElement | undefined;
  /** The name for a screen reader. Even with a heading inside, the container names itself. */
  label: string;
  /**
   * Class of the container that decides where it hangs. Not needed when the
   * `.popover` inside positions itself: a plain div does not change the
   * positioning reference.
   */
  class?: string;
  /** Where it hangs when that follows the trigger (`lib/popover-place.ts`), over the class's own. */
  style?: JSX.CSSProperties;
  children: JSX.Element;
}

/**
 * A popover container without a backdrop that closes itself on an outside press.
 *
 * AppLayout used to close everything from one `pointerdown`, and every new
 * popover meant adding a class to its exclusion list (forget it, and the popover
 * folds right after opening from its own button's press). Putting the closing
 * responsibility next to the opening place is shorter.
 *
 * No backdrop, no scroll lock, and it does not take focus (it does not stop a writing
 * hand). Escape is handled by AppLayout in one place (it folds the palette too, so it is
 * not caught twice here).
 *
 * AIDEV-NOTE: not the browser's `popover="auto"`: it folds on Escape by itself, and its top layer
 * leaves the place a panel hangs from to anchor positioning, which WebKit has only since 26
 */
export default function Popover(props: PopoverProps): JSX.Element {
  let panel: HTMLDivElement | undefined;

  createEffect(
    () => props.open,
    (open) => {
      if (!open) {
        return;
      }
      // Fold on the press itself. Staying until release makes the one press "through the
      // thing to dismiss" a miss
      const onPress = ({ target }: PointerEvent): void => {
        const inside =
          target instanceof Node &&
          (panel?.contains(target) || props.trigger?.()?.contains(target));
        if (!inside) {
          props.onClose();
        }
      };
      document.addEventListener("pointerdown", onPress);
      return () => document.removeEventListener("pointerdown", onPress);
    },
  );

  return (
    <Show when={props.open}>
      <div
        ref={panel}
        role="dialog"
        class={props.class}
        style={props.style}
        aria-label={props.label}
      >
        {props.children}
      </div>
    </Show>
  );
}
