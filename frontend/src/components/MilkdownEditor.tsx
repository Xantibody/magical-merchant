import { createEffect, createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { tableTargetPlugin } from "../lib/table-target-plugin";
import {
  Editor,
  rootCtx,
  defaultValueCtx,
  editorViewCtx,
  remarkStringifyOptionsCtx,
} from "@milkdown/kit/core";
import { Selection, TextSelection } from "@milkdown/kit/prose/state";
import {
  commonmark,
  createCodeBlockInputRule,
  wrapInBulletListInputRule,
  wrapInHeadingInputRule,
} from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { listener, listenerCtx } from "@milkdown/kit/plugin/listener";
import { cursor } from "@milkdown/kit/plugin/cursor";
import { history } from "@milkdown/kit/plugin/history";
import { clipboard } from "@milkdown/kit/plugin/clipboard";
import { trailing } from "@milkdown/kit/plugin/trailing";
import { highlight, highlightPluginConfig } from "@milkdown/plugin-highlight";
import { createParser } from "@milkdown/plugin-highlight/shiki";
import { getHighlighter } from "../lib/highlighter";
import { withKnownLanguages } from "../lib/highlight-parser";
import { buildLanguageSuggestions, ensureLanguageDatalist } from "../lib/language-suggestions";
import {
  closedFenceEnterPlugin,
  closeFenceInputRule,
  openFenceInputRule,
} from "../lib/code-fence-plugin";
import { cjkEmphasisPlugins } from "../lib/cjk-emphasis-plugin";
import { exitCodeBlockPlugin } from "../lib/exit-code-block-plugin";
import { codeBlockViewPlugin } from "../lib/code-block-view-plugin";
import { codeBlockActivePlugin } from "../lib/code-block-active-plugin";
import { taskItemPlugin } from "../lib/task-item-plugin";
import { hardbreakLiveDomSchema } from "../lib/hardbreak-schema";
import { imeKeyPlugin } from "../lib/ime-key-plugin";
import { listKeymapPlugin } from "../lib/list-keymap-plugin";
import { headingInputRule, headingKeymapPlugin } from "../lib/heading-plugin";
import { bulletListInputRule } from "../lib/bullet-list-input-rule";
import { linkInputRule } from "../lib/link-input-rule";
import { inputRuleUndoPlugin } from "../lib/input-rule-undo-plugin";
import { tabKeymapPlugin } from "../lib/tab-keymap-plugin";
import { hrSelectionPlugin } from "../lib/hr-selection-plugin";
import { DIAGRAM_SETTLED_EVENT, hasPendingDiagram } from "../lib/diagram-pending";
import { markdownPastePlugin } from "../lib/markdown-paste-plugin";
import { createPlaceholderPlugin } from "../lib/placeholder-plugin";
import { createNoteLinkPlugin, noteLinkRows } from "../lib/note-link-plugin";
import { noteLinkText } from "../lib/note-link-serializer";
import type { NoteLinkTarget } from "../lib/note-link-plugin";
import { createLineRowsPlugin } from "../lib/line-rows-plugin";
import type { LineOffer } from "../lib/line-rows-plugin";
import { slashRows } from "../lib/slash-rows";
import { createTextMarksPlugin } from "../lib/text-marks-plugin";
import type { MarksOffer } from "../lib/text-marks-plugin";
import { keepIn, lineRoom, seenThrough } from "../lib/line-room";
import { createGlyphPlugin } from "../lib/glyph-plugin";
import { createExamplePlugin } from "../lib/example-plugin";
import { createWide, hasPointer } from "../lib/media";
import { getShikiTheme } from "../lib/theme";
import FieldRows from "./FieldRows";
import TextMarks from "./TextMarks";
import { t } from "../lib/i18n";
import "../styles/editor.css";

/** The spot pressed in the preview. Once the editor is up, the caret goes here. */
interface CaretPoint {
  x: number;
  y: number;
  /** Scroll offset at the moment of the press. Unless restored first, the same point names another line */
  scrollTop: number;
}

interface MilkdownEditorProps {
  defaultValue?: string;
  onChange?: (markdown: string) => void;
  placeholder?: string;
  /**
   * The editor stands, or (with no arguments) is gone. `report` calls `onChange` now with what
   * was typed: left to itself that waits until the typing pauses, or until the teardown.
   */
  onEditorReady?: (editor?: Editor, report?: () => void) => void;
  caret?: CaretPoint;
  /** Link targets for the `[[` completion and the chips. Active only when given. */
  noteLinks?: () => NoteLinkTarget[];
  /** Registry that shows `:name:` as an image. Active only when given. */
  glyphs?: () => ReadonlyMap<string, string>;
  /** Heading to template examples. Never enters the document; shown as faint text only. */
  examples?: () => ReadonlyMap<string, string[]>;
}

/** How tall a row of a board is, for a finger and for a pointer, and its edges (foot-sheet.css). */
const ROW_H = { finger: 47, pointer: 32 };
const BOARD_EDGES = 8;
const ROWS_W = 240;

/** The board of the marks: four of them, and its edges (editor.css). */
const MARKS_W = 136;
const MARKS_H = 40;

/** Between a board and what it is about. */
const GAP = 4;

/**
 * The element that actually scrolls. The editor only grows with its content;
 * scrolling belongs to the same parent as the preview (Workspace's .detail-body).
 * Looking at overflow instead of binding to a class name keeps this component
 * free of the structure it is placed in.
 */
function closestScroller(el: HTMLElement): HTMLElement | undefined {
  for (let node: HTMLElement | null = el; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll") {
      return node;
    }
  }
  return undefined;
}

export default function MilkdownEditor(props: MilkdownEditorProps): JSX.Element {
  let host: HTMLDivElement | undefined;
  let ref: HTMLDivElement | undefined;
  let editor: Editor | undefined;
  /** Keeps the deferred caret placement from running after unmount. */
  let disposed = false;
  let cancelCaret: (() => void) | undefined;
  let report: (() => void) | undefined;
  /** What the word being typed could be. */
  const wide = createWide();
  const [offered, setOffered] = createSignal<LineOffer | null>(null);
  /** The words selected, while they can be made something. */
  const [marking, setMarking] = createSignal<MarksOffer | null>(null);

  /** Restore the view the preview had, then put the caret on the character at the pressed point. */
  const placeCaret = (created: Editor): void => {
    const { caret } = props;
    if (!caret) {
      return;
    }
    // Accept input right away (on mobile the keyboard starts opening here)
    created.action((ctx) => ctx.get(editorViewCtx).focus());
    // scrollTop was measured on the same scroll element the moment the preview was pressed
    const root = ref;
    const scroller = root ? closestScroller(root) : undefined;

    // Code decorations and diagrams grow in after create. Restoring scrollTop
    // while the height is still short gets it clamped, and the same point names
    // another line. Once the content is tall enough to reach the original scroll
    // offset, restore the view and place the caret
    let done = false;
    const pending: {
      observer?: ResizeObserver;
      deadline?: ReturnType<typeof setTimeout>;
      settled?: () => void;
    } = {};
    const cancel = (): void => {
      pending.observer?.disconnect();
      if (pending.settled) {
        root?.removeEventListener(DIAGRAM_SETTLED_EVENT, pending.settled);
      }
      if (pending.deadline !== undefined) {
        clearTimeout(pending.deadline);
      }
    };
    const apply = (force: boolean): void => {
      if (done || disposed) {
        return;
      }
      const grown = !scroller || scroller.scrollHeight - scroller.clientHeight >= caret.scrollTop;
      // At create time a diagram still occupies the height of its source. Resolving
      // the point before it finishes drawing makes everything below the diagram
      // name a different block (#168). With scrollTop 0 grown is always true, so
      // this wait is needed separately
      const drawn = !root || !hasPendingDiagram(root);
      if ((!grown || !drawn) && !force) {
        return;
      }
      done = true;
      cancel();
      if (scroller) {
        scroller.scrollTop = caret.scrollTop;
      }
      created.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        const found = view.posAtCoords({ left: caret.x, top: caret.y });
        // The geometry matches the preview (styles/workspace.test.ts), but a diagram
        // redraw or the like can still put it off. Then fall back to the end
        const selection = found
          ? TextSelection.near(view.state.doc.resolve(found.pos))
          : Selection.atEnd(view.state.doc);
        view.dispatch(view.state.tr.setSelection(selection));
        view.focus();
      });
    };
    pending.observer = new ResizeObserver(() => apply(false));
    created.action((ctx) => pending.observer?.observe(ctx.get(editorViewCtx).dom));
    // A diagram finishing may not change the height (the body is already long
    // enough, or the diagram is as tall as its source). Listen for the signal
    // instead of relying on ResizeObserver alone
    pending.settled = (): void => apply(false);
    root?.addEventListener(DIAGRAM_SETTLED_EVENT, pending.settled);
    // A diagram may end up shorter than in the preview and the height never
    // arrives. A diagram that never finishes drawing is cut off here too. After
    // 1 second, place the caret at the nearest spot visible at that moment
    pending.deadline = setTimeout(() => apply(true), 1000);
    // onCleanup has no owner here, after the await. The outer onCleanup calls this
    cancelCaret = cancel;
    apply(false);
  };

  // Showing or hiding the examples does not touch the document, so ProseMirror
  // has no reason to redraw. Dispatch one empty transaction to make it recompute
  // the decorations: neither document nor caret changes, only the faint text
  // appears or disappears
  createEffect(
    () => props.examples?.(),
    () => {
      editor?.action((ctx) => {
        const view = ctx.get(editorViewCtx);
        view.dispatch(view.state.tr);
      });
    },
  );

  const build = async (root: HTMLElement): Promise<void> => {
    const highlighter = await getHighlighter();

    // Shiki's Highlighter type is structurally compatible but comes from a
    // different copy of the package than the one @milkdown/plugin-highlight
    // resolves, so the nominal types do not line up.
    // Completion candidates for the language input (a datalist shared by code blocks)
    ensureLanguageDatalist(document, buildLanguageSuggestions(highlighter.getLoadedLanguages()));

    // Pass unloaded languages (mermaid and so on) through untouched to avoid a ShikiError (#101)
    const parser = withKnownLanguages(
      createParser(highlighter as Parameters<typeof createParser>[0], {
        theme: getShikiTheme(),
      }),
      highlighter.getLoadedLanguages(),
    );

    editor = await Editor.make()
      .config((ctx) => {
        ctx.set(rootCtx, root);
        if (props.defaultValue) {
          ctx.set(defaultValueCtx, props.defaultValue);
        }
        ctx.set(highlightPluginConfig.key, { parser });
        ctx.update(remarkStringifyOptionsCtx, (options) => ({
          ...options,
          handlers: { ...options.handlers, text: noteLinkText(options.handlers?.text) },
        }));
        if (props.onChange) {
          const { onChange } = props;
          ctx.get(listenerCtx).markdownUpdated((_ctx, markdown) => {
            onChange(markdown);
          });
        }
      })
      // The heading, bullet list and code block rules are replaced by ours (heading-plugin,
      // bullet-list-input-rule, code-fence-plugin)
      .use(
        commonmark.filter(
          (plugin) =>
            plugin !== wrapInHeadingInputRule &&
            plugin !== wrapInBulletListInputRule &&
            plugin !== createCodeBlockInputRule,
        ),
      )
      .use([
        headingInputRule,
        bulletListInputRule,
        linkInputRule,
        openFenceInputRule,
        closeFenceInputRule,
      ])
      .use(hardbreakLiveDomSchema)
      // The preview (markdown-it) draws tables and strikethrough by default. Now
      // that the editor is always open, without them here a note collapses into
      // paragraphs of pipes the moment it opens. Column resizing
      // (columnResizingPlugin) is not part of gfm and not in Markdown, so it stays out
      .use(gfm)
      .use(cjkEmphasisPlugins)
      .use(tableTargetPlugin)
      .use(listener)
      .use(highlight)
      .use(cursor)
      .use(history)
      // Ahead of the clipboard, which goes by the HTML whenever there is any
      .use(markdownPastePlugin)
      .use(clipboard)
      .use(trailing)
      .use(inputRuleUndoPlugin)
      .use(closedFenceEnterPlugin)
      .use(exitCodeBlockPlugin)
      .use(codeBlockViewPlugin)
      .use(codeBlockActivePlugin)
      .use(taskItemPlugin)
      .use(imeKeyPlugin)
      .use(listKeymapPlugin)
      .use(headingKeymapPlugin)
      .use(tabKeymapPlugin)
      .use(hrSelectionPlugin)
      .use(props.placeholder ? createPlaceholderPlugin(props.placeholder) : [])
      .use(props.noteLinks ? createNoteLinkPlugin(props.noteLinks) : [])
      .use(
        createLineRowsPlugin(
          (ctx) => [...(props.noteLinks ? [noteLinkRows(props.noteLinks)] : []), slashRows(ctx)],
          setOffered,
        ),
      )
      // Where a finger selects, its own menu stands beside the words: the bar has these instead
      .use(hasPointer() ? createTextMarksPlugin(setMarking) : [])
      .use(props.glyphs ? createGlyphPlugin(props.glyphs) : [])
      .use(props.examples ? createExamplePlugin(props.examples) : [])
      .create();

    // Torn down while create was pending (the list was stepped through quickly, or
    // the body was swapped). onCleanup already ran without knowing the editor, so
    // it is discarded here. The host uses onEditorReady as the signal that
    // ProseMirror exists; handing it one built on a root that is gone would send a
    // caret placement into nothing
    if (disposed) {
      editor.destroy();
      editor = undefined;
      return;
    }

    placeCaret(editor);
    const typed = editor.ctx.get(listenerCtx);
    report = (): void => typed.flush();
    props.onEditorReady?.(editor, report);
  };

  onSettled(() => {
    if (ref) {
      void build(ref);
    }
    return () => {
      disposed = true;
      cancelCaret?.();
      // Milkdown drops a report still waiting when its view goes
      report?.();
      editor?.destroy();
      props.onEditorReady?.();
    };
  });

  // The rows may be more than the page has room for: the one the arrow keys are on stays in sight
  createEffect(offered, (offer) => {
    if (offer) {
      host
        ?.querySelector('.line-rows [aria-selected="true"]')
        ?.scrollIntoView({ block: "nearest" });
    }
  });

  /** The rows hang from the word being typed, or stand on it where the page ends below it. */
  const beside = ({ rows, word }: LineOffer): JSX.CSSProperties => {
    if (!host) {
      return {};
    }
    const page = host.getBoundingClientRect();
    const seen = seenThrough(closestScroller(host));
    const tall = rows.length * (wide() ? ROW_H.pointer : ROW_H.finger) + BOARD_EDGES;
    const room = lineRoom(word, seen, tall + GAP);
    return {
      left: `${keepIn(word.left, ROWS_W, seen) - page.left}px`,
      width: `${ROWS_W}px`,
      "max-height": `${room.height - GAP}px`,
      ...(room.up
        ? { bottom: `${page.bottom - word.top + GAP}px` }
        : { top: `${word.bottom - page.top + GAP}px` }),
    };
  };

  /** The marks stand about the end of the selection that was let go, on the side it ran to. */
  const byWords = ({ end, upwards }: MarksOffer): JSX.CSSProperties => {
    if (!host) {
      return {};
    }
    const page = host.getBoundingClientRect();
    const seen = seenThrough(closestScroller(host));
    const { up } = lineRoom(end, seen, MARKS_H + GAP, upwards);
    const top = up ? end.top - MARKS_H - GAP : end.bottom + GAP;
    // That end can be out of sight, all of a long body selected: they stay at the edge nearest it
    const inSight = Math.max(seen.top, Math.min(top, seen.bottom - MARKS_H));
    return {
      left: `${keepIn(end.left - MARKS_W / 2, MARKS_W, seen) - page.left}px`,
      top: `${inSight - page.top}px`,
    };
  };

  const handleClick = (e: MouseEvent) => {
    if (!ref) {
      return;
    }
    const prosemirror = ref.querySelector(".ProseMirror") as HTMLElement | null;
    if (prosemirror && e.target === ref) {
      prosemirror.focus();
    }
  };

  return (
    <div ref={host} class="milkdown-editor" role="presentation" onClick={handleClick}>
      <div ref={ref} class="editor-content" />
      {/* What a word being typed could be: the rows a tag lists on Scrawl, at its line */}
      <Show when={offered()}>
        {(offer) => (
          <div class="line-rows board" style={beside(offer())}>
            <FieldRows label={offer().label} rows={offer().rows} at={offer().at} />
          </div>
        )}
      </Show>
      <Show when={marking()}>
        {(offer) => (
          <div
            class="text-marks board"
            role="toolbar"
            aria-label={t().editor.marks}
            style={byWords(offer())}
          >
            <TextMarks editor={editor} on={offer().on} />
          </div>
        )}
      </Show>
    </div>
  );
}

export { type CaretPoint, type MilkdownEditorProps };
