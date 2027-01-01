import { createEffect } from "solid-js";
import type { Accessor } from "solid-js";
import type { Editor } from "@milkdown/kit/core";
import { editorViewCtx } from "@milkdown/kit/core";
import { listenerCtx } from "@milkdown/kit/plugin/listener";
import type { EditorState } from "@milkdown/kit/prose/state";

/**
 * Hands `read` the editor's state as it is and after every change of it, and null while there is
 * no editor.
 *
 * AIDEV-NOTE: `selectionUpdated` is told while the transaction is still being applied, and hears
 * nothing when a press turns a paragraph into a code block. A listener cannot be taken off, but it
 * goes with the editor it was put on; `live` shuts it, so nothing is written after teardown.
 */
export function followState(
  editor: Accessor<Editor | undefined>,
  read: (state: EditorState | null) => void,
): void {
  createEffect(editor, (current) => {
    if (!current) {
      read(null);
      return;
    }
    let live = true;
    current.action((ctx) => {
      read(ctx.get(editorViewCtx).state);
      ctx.get(listenerCtx).stateUpdated((_ctx, state) => {
        if (live) {
          read(state);
        }
      });
    });
    return () => {
      live = false;
    };
  });
}
