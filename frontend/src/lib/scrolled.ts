/** Past this much of the top a page has been read into. A bounce at the top is not reading. */
const LEFT_TOP_PX = 2;

/**
 * Marks every vertical scroller under `root` that has left its top (`data-scrolled`), which is
 * what fades a page into the veil above it (palm.css) instead of a rule. One listener for all of
 * them: a scroll event does not bubble, but it can be caught on the way down.
 */
export function watchScrolled(root: HTMLElement): () => void {
  const onScroll = (e: Event): void => {
    const el = e.target;
    // Sideways rows of chips scroll too; only a page read downward has a top to leave
    if (el instanceof HTMLElement && el.scrollHeight > el.clientHeight + 1) {
      el.toggleAttribute("data-scrolled", el.scrollTop > LEFT_TOP_PX);
    }
  };
  root.addEventListener("scroll", onScroll, { capture: true, passive: true });
  return () => root.removeEventListener("scroll", onScroll, { capture: true });
}
