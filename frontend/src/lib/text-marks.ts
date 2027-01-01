import type { CmdKey } from "@milkdown/kit/core";
import {
  toggleEmphasisCommand,
  toggleInlineCodeCommand,
  toggleStrongCommand,
} from "@milkdown/kit/preset/commonmark";
import { toggleStrikethroughCommand } from "@milkdown/kit/preset/gfm";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorState } from "@milkdown/kit/prose/state";
import { t } from "./i18n";
import type { IconName } from "./icons";

/** Something the selected words can be made, and be again without. */
interface TextMark {
  /** Its name in the schema, which is what `marksOn` tells. */
  name: string;
  icon: IconName;
  label: () => string;
  command: CmdKey<unknown>;
}

export const TEXT_MARKS: readonly TextMark[] = [
  {
    name: "strong",
    icon: "text-b",
    label: () => t().editor.bold,
    command: toggleStrongCommand.key,
  },
  {
    name: "emphasis",
    icon: "text-italic",
    label: () => t().editor.italic,
    command: toggleEmphasisCommand.key,
  },
  {
    name: "strike_through",
    icon: "text-strikethrough",
    label: () => t().editor.strikethrough,
    command: toggleStrikethroughCommand.key,
  },
  {
    name: "inlineCode",
    icon: "code",
    label: () => t().editor.inlineCode,
    command: toggleInlineCodeCommand.key,
  },
];

/** The names of the marks on the selected words; null while no words are selected, or only code. */
export function marksOn({ selection, doc }: EditorState): ReadonlySet<string> | null {
  if (
    !(selection instanceof TextSelection) ||
    selection.empty ||
    selection.$from.parent.type.spec.code ||
    selection.$to.parent.type.spec.code
  ) {
    return null;
  }
  const on = new Set<string>();
  doc.nodesBetween(selection.from, selection.to, (node) => {
    for (const { type } of node.marks) {
      on.add(type.name);
    }
  });
  return on;
}
