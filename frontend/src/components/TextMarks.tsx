import { For } from "solid-js";
import type { JSX } from "@solidjs/web";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import type { Editor } from "@milkdown/kit/core";
import { TEXT_MARKS } from "../lib/text-marks";
import Icon from "./Icon";
import "../styles/markdown-toolbar.css";

interface TextMarksProps {
  editor: Editor | undefined;
  /** The names of the ones the selected words already are. */
  on: ReadonlySet<string>;
}

/**
 * What the selected words can be made: bold, italics, struck through, code. Beside them where a
 * pointer is (MilkdownEditor), and first on the bar over the keyboard on a phone (MarkdownToolbar),
 * whose own menu for the selection already stands beside them.
 */
export default function TextMarks(props: TextMarksProps): JSX.Element {
  const press = (command: (typeof TEXT_MARKS)[number]["command"]): void => {
    props.editor?.action((ctx) => {
      ctx.get(commandsCtx).call(command);
      ctx.get(editorViewCtx).focus();
    });
  };

  return (
    <For each={TEXT_MARKS}>
      {(mark) => (
        <button
          type="button"
          class="markdown-toolbar-tool"
          // Left to itself the press takes the focus off the body, and the selection with it
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => press(mark.command)}
          aria-pressed={props.on.has(mark.name) ? "true" : "false"}
          aria-label={mark.label()}
          title={mark.label()}
        >
          <Icon name={mark.icon} size={20} />
        </button>
      )}
    </For>
  );
}
