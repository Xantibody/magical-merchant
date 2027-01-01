import { commandsCtx } from "@milkdown/kit/core";
import type { Ctx } from "@milkdown/kit/ctx";
import { insertTableCommand } from "@milkdown/kit/preset/gfm";
import { setBlockType, wrapIn } from "@milkdown/kit/prose/commands";
import type { Command } from "@milkdown/kit/prose/state";
import { isInTable } from "@milkdown/kit/prose/tables";
import { setCodeBlock } from "./code-fence-plugin";
import { t } from "./i18n";
import type { ReadLine } from "./line-rows-plugin";
import { toggleBulletList, toggleOrderedList, toggleTaskItem } from "./list-commands";
import { answers, calledIn, slashWord, wordFor } from "./slash";

/** One thing a line can become. */
interface Shape {
  /** Its name in the string tables, and the word a `/` finds it by, which its row says. */
  id: keyof ReturnType<typeof t>["shapes"];
  /** What else it is typed as. The tables' own words are per language; these are Markdown's. */
  words: string[];
  /** Declines, asked without a dispatch, where the line stands in something that cannot hold it. */
  make: Command;
}

const code =
  (language: string): Command =>
  (state, dispatch) => {
    const { schema, selection, tr } = state;
    const made = setCodeBlock(tr, selection.from, schema.nodes.code_block, language);
    if (made) {
      dispatch?.(made.scrollIntoView());
    }
    return made !== null;
  };

const heading =
  (level: number): Command =>
  (state, dispatch) =>
    setBlockType(state.schema.nodes.heading, { level })(state, dispatch);

const quote: Command = (state, dispatch) => wrapIn(state.schema.nodes.blockquote)(state, dispatch);

/** The rule goes over the line, which is empty by then, so the writing goes on under it. */
const rule: Command = (state, dispatch) => {
  const { $from } = state.selection;
  const { hr } = state.schema.nodes;
  const index = $from.index(-1);
  if (!$from.node(-1).canReplaceWith(index, index, hr)) {
    return false;
  }
  dispatch?.(state.tr.insert($from.before(), hr.create()).scrollIntoView());
  return true;
};

const table =
  (ctx: Ctx): Command =>
  (state, dispatch) => {
    const { $from } = state.selection;
    if (
      !$from
        .node(-1)
        .canReplaceWith($from.index(-1), $from.indexAfter(-1), state.schema.nodes.table)
    ) {
      return false;
    }
    return dispatch ? ctx.get(commandsCtx).call(insertTableCommand.key) : true;
  };

const shapes = (ctx: Ctx): Shape[] => [
  { id: "table", words: [], make: table(ctx) },
  { id: "code", words: [], make: code("") },
  { id: "diagram", words: ["mermaid"], make: code("mermaid") },
  { id: "checklist", words: ["todo", "task"], make: toggleTaskItem },
  { id: "bullet", words: ["list"], make: toggleBulletList },
  { id: "number", words: ["ordered"], make: toggleOrderedList },
  { id: "heading", words: ["h2"], make: heading(2) },
  { id: "subheading", words: ["h3"], make: heading(3) },
  { id: "quote", words: [], make: quote },
  { id: "divider", words: ["hr", "rule"], make: rule },
];

/** What a `/` at the start of a line can make of it, a table first: no hand remembers that one. */
export function slashRows(ctx: Ctx): ReadLine {
  const all = shapes(ctx);
  return (before, view) => {
    const word = slashWord(before);
    const { state } = view;
    const { parent, parentOffset } = state.selection.$from;
    if (
      word === undefined ||
      parent.type.name !== "paragraph" ||
      parentOffset < parent.content.size ||
      isInTable(state)
    ) {
      return null;
    }
    const rows = all
      .filter(({ id, words, make }) => {
        const called = calledIn(({ shapes: named }) => named[id]);
        return answers(word, [...called, { name: id, typed: words }]) && make(state);
      })
      .map(({ id, make }) => ({
        id,
        label: t().shapes[id].name,
        aside: wordFor(id, t().shapes[id].name),
        run: () => {
          const to = view.state.selection.from;
          view.dispatch(view.state.tr.delete(to - before.length, to));
          make(view.state, view.dispatch);
          view.focus();
        },
      }));
    return { label: t().editor.shape, rows, typed: before.length };
  };
}
