import { codeBlockSchema, paragraphSchema } from "@milkdown/kit/preset/commonmark";
import { InputRule } from "@milkdown/kit/prose/inputrules";
import type { NodeType } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, TextSelection } from "@milkdown/kit/prose/state";
import type { Transaction } from "@milkdown/kit/prose/state";
import { liftTarget } from "@milkdown/kit/prose/transform";
import { $inputRule, $prose } from "@milkdown/kit/utils";
import { isImeComposing } from "./ime";

/** Whether the block at `pos` may be of `type` where it stands. */
function takes(tr: Transaction, pos: number, type: NodeType): boolean {
  const $pos = tr.doc.resolve(pos);
  return $pos.node(-1).canReplaceWith($pos.index(-1), $pos.indexAfter(-1), type);
}

/** Lifts the block at `pos` out of what holds it. Says where it went, or null when it cannot. */
function lifted(tr: Transaction, pos: number): number | null {
  const range = tr.doc.resolve(pos).blockRange();
  const target = range && liftTarget(range);
  if (!range || typeof target !== "number") {
    return null;
  }
  const before = tr.steps.length;
  tr.lift(range, target);
  return tr.mapping.slice(before).mapResult(pos).pos;
}

/**
 * Makes the block at `pos` a code block. An item that holds nothing else leaves its list: the
 * first block of one has to be a paragraph. null where no code can stand, in a table's cell.
 */
export function setCodeBlock(
  tr: Transaction,
  pos: number,
  type: NodeType,
  language: string,
): Transaction | null {
  const at = takes(tr, pos, type) ? pos : lifted(tr, pos);
  return at !== null && takes(tr, at, type) ? tr.setBlockType(at, at, type, { language }) : null;
}

/**
 * A fence at the start of a line, then a space or Enter, makes a code block.
 *
 * Replaces Milkdown's rule, which declined on the line a Shift+Enter made and in a list item,
 * whose first block has to be a paragraph: the fence stayed as text and was saved escaped, so the
 * viewer drew it as it was typed. Here that line becomes a block of its own first, and an item
 * that holds only the fence leaves the list, as it does in Notion.
 */
export const openFenceInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      /(?:^|(?<leaf>\uFFFC))```(?<language>[^\s`]*)\s$/u,
      (state, match, start, end) => {
        const type = codeBlockSchema.type(ctx);
        const { tr } = state;
        let at = start;
        if (match.groups?.leaf) {
          if (state.doc.nodeAt(start)?.type.name !== "hardbreak") {
            return null;
          }
          tr.delete(start, end).split(start);
          at = start + 2;
        } else {
          tr.delete(start, end);
        }
        return setCodeBlock(tr, at, type, match.groups?.language ?? "");
      },
    ),
);

/** Set on the transaction that closed a block, until anything else is typed or selected. */
const justClosed = new PluginKey<boolean>("CODE_FENCE_JUST_CLOSED");

/** Markdown written inside a code block has fences of its own. */
const HOLDS_FENCES = new Set(["markdown", "md", "mdx"]);

/**
 * A closing fence, alone on the last line of the code, ends the block and goes on under it.
 *
 * Without it the fence stayed in the code, and so did everything written after it.
 */
export const closeFenceInputRule = $inputRule(
  (ctx) =>
    new InputRule(
      /\n```$/u,
      (state, _match, start, end) => {
        const $end = state.doc.resolve(end);
        const block = $end.parent;
        if (
          block.type !== codeBlockSchema.type(ctx) ||
          $end.parentOffset !== block.content.size ||
          HOLDS_FENCES.has(String(block.attrs.language).toLowerCase())
        ) {
          return null;
        }
        const paragraph = paragraphSchema.type(ctx);
        const tr = state.tr.delete(start, end);
        const under = tr.mapping.map($end.after());
        const next = tr.doc.resolve(under).nodeAfter;
        if (next?.type !== paragraph || next.content.size > 0) {
          tr.insert(under, paragraph.create());
        }
        return tr
          .setSelection(TextSelection.create(tr.doc, under + 1))
          .setMeta(justClosed, true)
          .scrollIntoView();
      },
      { inCode: "only" },
    ),
);

/**
 * Takes the Enter a hand types after a closing fence out of habit. The caret is already on the
 * line under the code, so it would only leave a blank one there.
 */
export const closedFenceEnterPlugin = $prose(
  () =>
    new Plugin<boolean>({
      key: justClosed,
      state: {
        init: () => false,
        apply: (tr, closed) =>
          (tr.getMeta(justClosed) as boolean | undefined) ??
          (closed && !tr.docChanged && !tr.selectionSet),
      },
      props: {
        handleKeyDown(view, event) {
          if (event.key !== "Enter" || isImeComposing(event) || !justClosed.getState(view.state)) {
            return false;
          }
          view.dispatch(view.state.tr.setMeta(justClosed, false));
          return true;
        },
      },
    }),
);
