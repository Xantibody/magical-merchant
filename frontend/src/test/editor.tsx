import { render } from "@solidjs/testing-library";
import { expect } from "vitest";
import { editorViewCtx, serializerCtx } from "@milkdown/kit/core";
import type { Editor } from "@milkdown/kit/core";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import MilkdownEditor from "../components/MilkdownEditor";

interface MountedEditor {
  container: HTMLElement;
  editor: Editor;
  view: EditorView;
  select: (text: string, at?: "start" | "end") => void;
  markdown: () => string;
}

/** The writing screen's editor over `source`, the caret at its end, as a test types into it. */
export async function mountEditor(source = ""): Promise<MountedEditor> {
  let editor: Editor | undefined;
  const { container } = render(() => (
    <MilkdownEditor
      defaultValue={source}
      onEditorReady={(value) => {
        editor = value;
      }}
      noteLinks={() => [{ id: "20260920_120000", title: "Linked note" }]}
    />
  ));
  await expect.poll(() => editor, { timeout: 10_000 }).toBeDefined();
  const created = editor;
  if (!created) {
    throw new Error("Editor did not mount");
  }
  const view = created.action((ctx) => ctx.get(editorViewCtx));
  /** Selects `text`, or puts the caret `at` its start or its end. */
  const select = (text: string, at?: "start" | "end") => {
    let from = -1;
    view.state.doc.descendants((node, pos) => {
      const found = node.isTextblock ? node.textContent.indexOf(text) : -1;
      if (from === -1 && found !== -1) {
        from = pos + 1 + found;
      }
    });
    expect(from).toBeGreaterThan(-1);
    const to = from + text.length;
    view.dispatch(
      view.state.tr.setSelection(
        TextSelection.create(view.state.doc, at === "end" ? to : from, at === "start" ? from : to),
      ),
    );
    view.focus();
  };
  const markdown = () => created.action((ctx) => ctx.get(serializerCtx)(view.state.doc));
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
  view.focus();
  return { container, editor: created, view, select, markdown };
}
