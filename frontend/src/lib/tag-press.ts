import { normalizeTag } from "./tags";

/**
 * The tag a press landed on, wherever `#tag` words are drawn: a record's line, a body
 * (`.tag-inline`, by `TagText.tsx` and `tag-markdown.ts`). Undefined off them, and when the press
 * was a drag that selected some of the text: that is a copy in progress.
 */
export function tagAt(e: Event): string | undefined {
  const word = e.target instanceof Element ? e.target.closest(".tag-inline") : null;
  return word && globalThis.getSelection()?.isCollapsed !== false
    ? normalizeTag(word.textContent)
    : undefined;
}
