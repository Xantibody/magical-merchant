import { createEffect, createMemo, createSignal, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { commandsCtx, editorViewCtx } from "@milkdown/kit/core";
import type { Editor, CmdKey } from "@milkdown/kit/core";
import {
  addRowBeforeCommand,
  addRowAfterCommand,
  addColBeforeCommand,
  addColAfterCommand,
  exitTable,
} from "@milkdown/kit/preset/gfm";
import { deleteColumn, deleteTable, isInTable, selectedRect } from "@milkdown/kit/prose/tables";
import { closeHistory, undo, undoDepth } from "@milkdown/kit/prose/history";
import type { Command, EditorState } from "@milkdown/kit/prose/state";
import { alignColumn, alignmentAt, removeTableRow } from "../lib/table-commands";
import { tableTargetKey, TABLE_SELECTION_UPDATED } from "../lib/table-target-plugin";
import { t } from "../lib/i18n";
import Choices from "./Choices";
import FootSheet from "./FootSheet";

interface TableSheetProps {
  editor: Editor;
  onClose: () => void;
  /** How far an on-screen keyboard reaches into the window: the body keeps it open. */
  lift?: number;
}

/**
 * What the table the caret is in can be asked, called from the writing bar's table (MarkdownToolbar).
 * The row and the column it would act on are marked in the body for as long as it is up, and the
 * body keeps the caret and the keyboard.
 */
export default function TableSheet(props: TableSheetProps): JSX.Element {
  // The sheet lives no longer than the editor it was called on
  const view = props.editor.action((ctx) => ctx.get(editorViewCtx));
  const [state, setState] = createSignal<EditorState>(view.state);
  const inside = createMemo(() => isInTable(state()));

  let layer: HTMLDivElement | undefined;

  const mark = (on: boolean): void => {
    if (!view.isDestroyed) {
      const tr = view.state.tr.setMeta(tableTargetKey, on).setMeta("addToHistory", false);
      view.dispatch(on ? tr.scrollIntoView() : tr);
    }
  };

  onSettled(() => {
    const follow = (): void => {
      setState(view.state);
    };
    view.dom.addEventListener(TABLE_SELECTION_UPDATED, follow);
    // Under a thumb the sheet is as wide as the page: the body gives up its height too, or the
    // row being asked about would be the one behind it (markdown-toolbar.css)
    const height = layer?.querySelector<HTMLElement>(".foot-sheet")?.offsetHeight ?? 0;
    document.body.style.setProperty("--foot-taken", `${height}px`);
    mark(true);
    // Escape is taken before the body sees it, which would select the cell the caret is in
    const escape = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        props.onClose();
      }
    };
    globalThis.addEventListener("keydown", escape, true);
    return () => {
      view.dom.removeEventListener(TABLE_SELECTION_UPDATED, follow);
      globalThis.removeEventListener("keydown", escape, true);
      document.body.style.removeProperty("--foot-taken");
      mark(false);
    };
  });

  // The arrow keys still move the caret under it: out of the table there is nothing to ask
  createEffect(inside, (still) => {
    if (!still) {
      props.onClose();
    }
  });

  const run = (action: () => void): void => {
    // An IME is converting: what it has not confirmed would be lost
    if (view.composing) {
      return;
    }
    view.dispatch(closeHistory(view.state.tr));
    action();
    props.onClose();
    view.focus();
  };
  const command =
    <T,>(key: CmdKey<T>): (() => void) =>
    () =>
      run(() => props.editor.action((ctx) => ctx.get(commandsCtx).call(key)));
  const prose =
    (action: Command): (() => void) =>
    () =>
      run(() => action(view.state, view.dispatch));

  const rows = () => [
    {
      id: "row-before",
      label: t().editor.rowBefore,
      disabled: !inside() || selectedRect(state()).top === 0,
      run: command(addRowBeforeCommand.key),
    },
    { id: "row-after", label: t().editor.rowAfter, run: command(addRowAfterCommand.key) },
    {
      id: "row-delete",
      label: t().editor.deleteRow,
      disabled: !removeTableRow(state()),
      run: prose(removeTableRow),
    },
  ];
  const columns = () => [
    { id: "column-before", label: t().editor.columnBefore, run: command(addColBeforeCommand.key) },
    { id: "column-after", label: t().editor.columnAfter, run: command(addColAfterCommand.key) },
    { id: "column-delete", label: t().editor.deleteColumn, run: prose(deleteColumn) },
  ];
  const alignments = () =>
    (["left", "center", "right"] as const).map((side) => ({
      id: side,
      label: t().editor[side],
      on: alignmentAt(state()) === side,
      run: prose(alignColumn(side)),
    }));
  const whole = () => [
    { id: "exit", label: t().editor.exitTable, run: command(exitTable.key) },
    { id: "delete", label: t().editor.deleteTable, run: prose(deleteTable) },
    {
      id: "undo",
      label: t().editor.undo,
      disabled: undoDepth(state()) === 0,
      run: prose(undo),
    },
  ];

  return (
    // A press on it leaves the caret, and the half-typed word of an IME, where they are
    <div ref={layer} role="presentation" onMouseDown={(event) => event.preventDefault()}>
      <FootSheet label={t().editor.table} lift={props.lift} onClose={() => props.onClose()}>
        <Choices label={t().editor.rows} choices={rows()} />
        <Choices label={t().editor.columns} choices={columns()} />
        <Choices label={t().editor.alignment} choices={alignments()} />
        <Choices label={t().editor.table} choices={whole()} />
      </FootSheet>
    </div>
  );
}
