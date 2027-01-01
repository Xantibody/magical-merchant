import { inlineCodeSchema, linkSchema, sanitizeLinkHref } from "@milkdown/kit/preset/commonmark";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import type { EditorState } from "@milkdown/kit/prose/state";
import { $inputRule } from "@milkdown/kit/utils";

/** Whether a code span has been begun before `pos` and not yet closed. A closed one is a mark. */
function inOpenCode(state: EditorState, pos: number): boolean {
  const $pos = state.doc.resolve(pos);
  return $pos.parent.textBetween(0, $pos.parentOffset).split("`").length % 2 === 0;
}

/**
 * `[words](address)` becomes a link when its last bracket is typed.
 *
 * Milkdown has no rule for it: the brackets stayed as text and were saved escaped, so the viewer
 * drew them, and the address, as they were typed. A `[[ID]]` is a note link, not one of these.
 */
export const linkInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      /(?<![!\\[])\[(?<words>[^[\]]*[^[\]\s][^[\]]*)\]\((?<address>[^()\s]+)\)$/u,
      (state, match, start, end) => {
        const words = match.groups?.words ?? "";
        const href = sanitizeLinkHref(match.groups?.address);
        const from = start + 1;
        const to = from + words.length;
        const code = inlineCodeSchema.type(ctx);
        if (
          !href ||
          inOpenCode(state, start) ||
          state.doc.rangeHasMark(start, from, code) ||
          state.doc.rangeHasMark(to, end, code)
        ) {
          return null;
        }
        const link = linkSchema.type(ctx);
        return state.tr
          .addMark(from, to, link.create({ href }))
          .delete(to, end)
          .delete(start, from)
          .removeStoredMark(link);
      },
    ),
);
