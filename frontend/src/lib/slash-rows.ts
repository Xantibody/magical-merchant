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

/** One thing a line can become. */
interface Shape {
  /** Its name in the string tables, and what a `/` finds it by first. */
  id: keyof ReturnType<typeof t>["shapes"];
  /** What else it is typed as. The table's own words are per language; these are Markdown's. */
  words: string[];
  /** What makes it without the `/`. */
  typed?: string;
  /** Declines, asked without a dispatch, where the line stands in something that cannot hold it. */
  make: Command;
}

/**
 * The whole line being one `/word`, as on Scrawl. The full-width slash is what a Japanese keyboard
 * gives while the IME is on. A space ends it, so a line that begins with a path stays a line.
 */
const SLASH_LINE = /^[/／](?<word>\S*)$/u;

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
  { id: "code", words: [], typed: "```", make: code("") },
  { id: "diagram", words: ["mermaid"], typed: "mermaid", make: code("mermaid") },
  { id: "checklist", words: ["todo", "task"], typed: "- [ ]", make: toggleTaskItem },
  { id: "bullets", words: ["list"], typed: "-", make: toggleBulletList },
  { id: "numbers", words: ["ordered"], typed: "1.", make: toggleOrderedList },
  { id: "heading", words: ["h2"], typed: "##", make: heading(2) },
  { id: "subheading", words: ["h3"], typed: "###", make: heading(3) },
  { id: "quote", words: [], typed: ">", make: quote },
  { id: "rule", words: ["hr", "divider"], typed: "---", make: rule },
];

/**
 * What a `/` at the start of a line can make of it. Every shape has its own way to be typed, said
 * after its name; the list is for the ones no hand remembers, a table first.
 */
export function slashRows(ctx: Ctx): ReadLine {
  const all = shapes(ctx);
  return (before, view) => {
    const word = SLASH_LINE.exec(before)?.groups?.word.toLowerCase();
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
    const finds = ({ id, words }: Shape): boolean => {
      const { name, reading } = t().shapes[id];
      return (
        name.toLowerCase().includes(word) ||
        [id, reading, ...words].some((other) => other.startsWith(word))
      );
    };
    const rows = all
      .filter((shape) => finds(shape) && shape.make(state))
      .map(({ id, typed, make }) => ({
        id,
        label: t().shapes[id].name,
        aside: typed,
        run: () => {
          const to = view.state.selection.from;
          view.dispatch(view.state.tr.delete(to - before.length, to));
          make(view.state, view.dispatch);
          view.focus();
        },
      }));
    return { label: t().editor.shape, rows };
  };
}
