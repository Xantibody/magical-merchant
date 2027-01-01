import { $prose } from "@milkdown/kit/utils";
import { Plugin, TextSelection } from "@milkdown/kit/prose/state";
import type { Command } from "@milkdown/kit/prose/state";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import { t } from "./i18n";
import type { ReadLine } from "./line-rows-plugin";
import { splitNoteLinks } from "./note-link";

/** The link target candidates. Workspace builds them from the current list and passes them. */
export interface NoteLinkTarget {
  id: string;
  title: string;
}

interface LinkRange {
  from: number;
  to: number;
  id: string;
  /** The display text written after `|`. The chip prefers this over the title. */
  alias: string | null;
}

/** Collect the positions of `[[ID]]` in the document. */
function linkRanges(doc: ProseNode): LinkRange[] {
  const ranges: LinkRange[] = [];
  doc.descendants((node, pos) => {
    if (node.type.spec.code) {
      return false;
    }
    if (
      !node.isText ||
      !node.text?.includes("[[") ||
      node.marks.some((mark) => mark.type.spec.code)
    ) {
      return;
    }
    let offset = 0;
    for (const segment of splitNoteLinks(node.text)) {
      if (segment.id !== null) {
        ranges.push({
          from: pos + offset,
          to: pos + offset + segment.text.length,
          id: segment.id,
          alias: segment.alias,
        });
      }
      offset += segment.text.length;
    }
  });
  return ranges;
}

function titleOf(targets: NoteLinkTarget[], id: string): string | undefined {
  return targets.find((target) => target.id === id)?.title;
}

/**
 * Type `[[`. The closing brackets are not inserted: noteLinkRows below takes the rest,
 * and it is completed to `[[ID]]` the moment an ID is chosen. On a phone keyboard the
 * brackets sit deep in the symbol plane and take two steps, so an entry from the format
 * bar is provided.
 */
export const startNoteLink: Command = (state, dispatch) => {
  dispatch?.(state.tr.insertText("[[").scrollIntoView());
  return true;
};

/** What a `[[` being typed could be. The one chosen completes the half-typed `[[query` to `[[ID]]`. */
export function noteLinkRows(targets: () => NoteLinkTarget[]): ReadLine {
  return (before, view) => {
    const query = /\[\[(?<query>[^\n[\]]*)$/u.exec(before)?.groups?.query;
    if (query === undefined) {
      return null;
    }
    const rows = targets()
      .filter((target) => target.title.includes(query) || target.id.startsWith(query))
      .slice(0, 6)
      .map((target) => ({
        id: target.id,
        label: target.title,
        run: () => {
          const { state } = view;
          const to = state.selection.from;
          view.dispatch(state.tr.insertText(`${target.id}]]`, to - query.length, to));
          view.focus();
        },
      }));
    return { label: t().editor.noteLink, rows, typed: query.length + 2 };
  };
}

/**
 * Shows a `[[ID]]` link as a chip of its title.
 *
 * No node is added to the schema: the stored form stays plain text in the body, and a
 * decoration swaps only the display for the title. While the cursor touches the range,
 * the stored form is shown as it is (the same manner as a code block's is-active).
 */
export function createNoteLinkPlugin(targets: () => NoteLinkTarget[]): MilkdownPlugin {
  return $prose(
    () =>
      new Plugin({
        props: {
          decorations(state) {
            // Fast path: do not scan a document with no links on every keystroke
            if (!state.doc.textContent.includes("[[")) {
              return DecorationSet.empty;
            }
            const { from, to } = state.selection;
            const decos: Decoration[] = [];
            for (const range of linkRanges(state.doc)) {
              // Even touching an edge returns the stored form: typing beside it, it does
              // not suddenly change shape
              if (from <= range.to && to >= range.from) {
                decos.push(Decoration.inline(range.from, range.to, { class: "note-link-source" }));
              } else {
                decos.push(
                  Decoration.inline(range.from, range.to, { class: "note-link-hidden" }),
                  Decoration.widget(
                    range.from,
                    (view) => {
                      const chip = document.createElement("span");
                      chip.className = "note-link-chip";
                      chip.textContent =
                        range.alias ?? titleOf(targets(), range.id) ?? `[[${range.id}]]`;
                      // Pressing it puts the cursor inside; the stored form appears and can be edited
                      chip.addEventListener("mousedown", (e) => {
                        e.preventDefault();
                        view.dispatch(
                          view.state.tr.setSelection(
                            TextSelection.create(view.state.doc, range.from + 2),
                          ),
                        );
                        view.focus();
                      });
                      return chip;
                    },
                    { side: 1 },
                  ),
                );
              }
            }
            return DecorationSet.create(state.doc, decos);
          },
        },
      }),
  );
}
