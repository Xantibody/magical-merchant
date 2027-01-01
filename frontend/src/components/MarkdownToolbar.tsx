import { createEffect, createSignal, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import type { CmdKey, Editor } from "@milkdown/kit/core";
import { commandsCtx, editorViewCtx, rootCtx } from "@milkdown/kit/core";
import { listenerCtx } from "@milkdown/kit/plugin/listener";
import {
  sinkListItemCommand,
  liftListItemCommand,
  createCodeBlockCommand,
} from "@milkdown/kit/preset/commonmark";
import { insertTableCommand } from "@milkdown/kit/preset/gfm";
import { isInTable } from "@milkdown/kit/prose/tables";
import type { Command, EditorState } from "@milkdown/kit/prose/state";
import { exitCodeBlock, isInCodeBlock } from "../lib/block-commands";
import { toggleBulletList, toggleOrderedList, toggleTaskItem } from "../lib/list-commands";
import { startNoteLink } from "../lib/note-link-plugin";
import { t } from "../lib/i18n";
import { createKeyboardTop, keyboardTopStyle } from "../lib/keyboard";
import { marksOn } from "../lib/text-marks";
import Icon from "./Icon";
import TextMarks from "./TextMarks";
import type { IconName } from "../lib/icons";
import "../styles/markdown-toolbar.css";

interface MarkdownToolbarProps {
  editor: Editor | undefined;
  /** Done writing, back to reading. */
  onDone: () => void;
  /** Asks the table the caret is in (TableSheet): one is not put inside another. */
  onTable: () => void;
  /**
   * The row at the foot, where a pointer comes to it. Without one it is a bar of its own on the
   * body, over the keyboard.
   */
  row?: HTMLElement;
}

/** One button. label is used for both aria-label and title. */
interface ToolbarButton {
  /** A button shown as an icon. Has either this or `glyph`, never both */
  icon?: IconName;
  /** A button whose symbol carries the meaning (`[[`) is shown as text, not an icon */
  glyph?: string;
  label: () => string;
  run: (editor: Editor) => void;
  /** A button shown only while this is true. Buttons without it always show */
  when?: () => boolean;
  /** A button that stays in the row but cannot be pressed while this is false */
  enabled?: () => boolean;
  /** A button whose purpose is to let go of the body's focus. Not restored after it runs */
  releases?: true;
}

/** Fire a command registered with Milkdown. */
const milkdown =
  <T,>(key: CmdKey<T>) =>
  (editor: Editor): void => {
    editor.action((ctx) => ctx.get(commandsCtx).call(key));
  };

/** Fire a plain ProseMirror command that bypasses Milkdown's command registry. */
const prose =
  (command: Command) =>
  (editor: Editor): void =>
    editor.action((ctx) => {
      const view = ctx.get(editorViewCtx);
      command(view.state, view.dispatch);
    });

/** The body's contenteditable. The element the toolbar hands focus to and takes it back from. */
function bodyElement(editor: Editor): HTMLElement | null {
  return (
    editor.action((ctx) => {
      const root = ctx.get(rootCtx) as HTMLElement;
      return root.querySelector<HTMLElement>(".ProseMirror");
    }) ?? null
  );
}

/**
 * Fold the keyboard. There is no API to ask it to close; letting go of the
 * body's focus is the only way. The exit for reading down to the end after writing.
 */
function closeKeyboard(editor: Editor): void {
  bodyElement(editor)?.blur();
}

/**
 * The writing bar: above the phone keyboard, and on the row at the foot of a wide window: the word
 * that ends the writing, then the notation. Same order as the mobile versions of Slack, Notion and
 * Obsidian, hardest syntax to
 * type first: list kinds (`- `, `1. ` and `- [ ]` input rules rarely fire through an IME),
 * indentation, a link to a note, code, a table. Inside a table the last of them raises what that
 * table can be asked instead.
 *
 * Kept to 8 buttons plus close (the exit-block button shows only inside a code
 * block). One row above the keyboard runs out of width just lining up 44px hit
 * targets, so anything with another way in (a rule via the `---` input rule,
 * block deletion via select and delete) is not placed here.
 */
export default function MarkdownToolbar(props: MarkdownToolbarProps): JSX.Element {
  let bar: HTMLDivElement | undefined;
  const toolbarTop = createKeyboardTop();
  // Whether to show "exit block". It only means something inside a code block
  const [inCodeBlock, setInCodeBlock] = createSignal(false);
  // A table goes only on an empty caret in a plain paragraph: never over selected prose, never
  // into a code fragment, never into another table
  const [canInsertTable, setCanInsertTable] = createSignal(false);
  const [inTable, setInTable] = createSignal(false);
  // What the selected words are made; null while none are selected
  const [marked, setMarked] = createSignal<ReadonlySet<string> | null>(null);
  const readCaret = (state: EditorState): void => {
    const { selection } = state;
    const { $from, $to } = selection;
    setMarked(marksOn(state));
    setInCodeBlock(isInCodeBlock(selection));
    const inside = isInTable(state);
    setInTable(inside);
    setCanInsertTable(
      selection.empty && $from.sameParent($to) && $from.parent.type.name === "paragraph" && !inside,
    );
  };

  // Mark the body while the bar floats: the column gives up its height, so the lines being typed
  // never sit behind the buttons. On the row at the foot it lies over nothing
  createEffect(
    () => props.row === undefined,
    (floats) => {
      if (!floats) {
        return;
      }
      document.body.classList.add("md-toolbar-open");
      return () => document.body.classList.remove("md-toolbar-open");
    },
  );

  // Track where the caret is. `selectionUpdated` is told while the transaction is still being
  // applied, and hears nothing when a press turns a paragraph into a code block. A listener subscription cannot be removed, but it
  // attaches to an instance discarded with the editor, so it does not pile up.
  // live shuts it so nothing is written after teardown
  createEffect(
    () => props.editor,
    (editor) => {
      if (!editor) {
        setInCodeBlock(false);
        setCanInsertTable(false);
        setInTable(false);
        setMarked(null);
        return;
      }
      let live = true;
      editor.action((ctx) => {
        readCaret(ctx.get(editorViewCtx).state);
        ctx.get(listenerCtx).stateUpdated((_ctx, state) => {
          if (live) {
            readCaret(state);
          }
        });
      });
      return () => {
        live = false;
      };
    },
  );

  // They come in at the start of the bar, which may have been scrolled past
  createEffect(
    () => marked() !== null,
    (selected) => {
      if (selected) {
        bar?.scrollTo({ left: 0 });
      }
    },
  );

  const exec = (button: ToolbarButton) => {
    const { editor } = props;
    if (!editor) {
      return;
    }
    button.run(editor);
    if (!button.releases) {
      bodyElement(editor)?.focus();
    }
  };

  const buttons: ToolbarButton[] = [
    { icon: "list-bullets", label: () => t().editor.bulletList, run: prose(toggleBulletList) },
    { icon: "list-numbers", label: () => t().editor.orderedList, run: prose(toggleOrderedList) },
    { icon: "list-checks", label: () => t().editor.taskList, run: prose(toggleTaskItem) },
    {
      icon: "text-outdent",
      label: () => t().editor.outdent,
      run: milkdown(liftListItemCommand.key),
    },
    { icon: "text-indent", label: () => t().editor.indent, run: milkdown(sinkListItemCommand.key) },
    { glyph: "[[", label: () => t().editor.noteLink, run: prose(startNoteLink) },
    {
      icon: "code-block",
      label: () => t().editor.codeBlock,
      run: milkdown(createCodeBlockCommand.key),
    },
    {
      icon: "table",
      label: () => (inTable() ? t().editor.table : t().editor.insertTable),
      run: (editor) => {
        if (inTable()) {
          props.onTable();
        } else {
          milkdown(insertTableCommand.key)(editor);
        }
      },
      enabled: () => inTable() || canInsertTable(),
    },
    // A phone has no Mod-Enter, so inside a code block this is the only way out
    {
      icon: "arrow-line-down",
      label: () => t().editor.exitBlock,
      run: prose(exitCodeBlock),
      when: inCodeBlock,
    },
    {
      icon: "caret-down",
      label: () => t().editor.closeKeyboard,
      run: closeKeyboard,
      releases: true,
    },
  ];

  return (
    <Show when={props.editor}>
      <Portal mount={props.row}>
        <div
          ref={bar}
          class={["markdown-toolbar", props.row ? "foot-near" : "markdown-toolbar--bar"]}
          role="toolbar"
          aria-label={t().editor.toolbar}
          style={props.row ? undefined : keyboardTopStyle(toolbarTop())}
        >
          <button type="button" class="foot-word" onClick={() => props.onDone()}>
            {t().viewer.done}
          </button>
          <Show when={props.row ? null : marked()}>
            {(on) => <TextMarks editor={props.editor} on={on()} />}
          </Show>
          {buttons.map((button) => (
            <Show when={button.when?.() ?? true}>
              <button
                type="button"
                class={[
                  "markdown-toolbar-tool",
                  { "markdown-toolbar-release": button.releases === true },
                ]}
                // The default pointerdown action takes focus off the body. During an
                // IME conversion that drops the half-typed characters unconfirmed (#102)
                onPointerDown={(e) => e.preventDefault()}
                disabled={!(button.enabled?.() ?? true)}
                onClick={() => exec(button)}
                aria-label={button.label()}
                title={button.label()}
              >
                <Show
                  when={button.icon}
                  fallback={<span class="markdown-toolbar-glyph">{button.glyph}</span>}
                >
                  {(icon) => <Icon name={icon()} size={20} />}
                </Show>
              </button>
            </Show>
          ))}
        </div>
      </Portal>
    </Show>
  );
}
