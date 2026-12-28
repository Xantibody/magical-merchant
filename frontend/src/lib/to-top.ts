/** Back to the top of a list, where its newest are. No glide where motion is turned down. */
export function toTop(scroller: Element | null | undefined): void {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller?.scrollTo({ top: 0, behavior: still ? "auto" : "smooth" });
}
