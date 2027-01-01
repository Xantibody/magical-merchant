import { onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";

interface UnderProps {
  /** Its name for a screen reader, the row over it. Left out where what is in it has its own. */
  label?: string;
  children: JSX.Element;
}

/**
 * What a press on a row brings out, right under that row and in the page itself. Few and short: a
 * line of marks, a few words to choose from. The page is not covered, so the eye stays where the
 * press was, and the next press can be on anything else.
 *
 * What is long, or has to be typed, rises from the foot instead (`FootSheet`). Whoever shows this
 * keeps it on the shell's one sheet (`shell.openSheet`), so the one Escape and Android's back put
 * it away as they do the rest.
 */
export default function Under(props: UnderProps): JSX.Element {
  let root: HTMLDivElement | undefined;

  onSettled(() => {
    // Under the last row on the screen it would open out of sight
    root?.scrollIntoView({ block: "nearest" });
    // Opened by the row's own button, what is under it is next on Tab's way, so the keys stay
    // where they are. Called by a key of the page, nothing holds them, and Tab from there would
    // start at the top. Once it goes, keys left on it go back to the row
    const had = document.activeElement;
    if (had === null || had === document.body) {
      root?.focus({ preventScroll: true });
    }
    return () => {
      const lost = document.activeElement;
      const dropped = lost === null || lost === document.body || root?.contains(lost);
      if (dropped && had instanceof HTMLElement && had.isConnected) {
        had.focus({ preventScroll: true });
      }
    };
  });

  return (
    <div
      class="under"
      role={props.label ? "group" : undefined}
      aria-label={props.label}
      tabindex={-1}
      ref={root}
    >
      {props.children}
    </div>
  );
}
