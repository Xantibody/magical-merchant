---
name: editor
description: Milkdown editor architecture, plugin policy, IME handling, and performance constraints. Use when touching the editor, Markdown rendering, or anything the cursor lives in.
---

# Editor (Milkdown)

## Performance principles — non-negotiable

1. **Keep the DOM small** — never let node count grow linearly with document size
2. **Localize conversion** — convert only the changed line/block; never
   re-convert the whole document and swap innerHTML
3. **Preserve scroll & selection** — cursor, selection, and scroll offset must
   survive every DOM update

Reject any implementation violating these, regardless of feature completeness.

## Loading discipline

Milkdown + ProseMirror load **lazily** (`lazy(() => import(...))` in
Workspace), and the writing screen is what mounts it: a note opens in the
viewer, so opening one does not pull the editor in.
`MarkdownToolbar` waits for the editor instance, so merely listing notes does
not pull the editor bundle in. The map (`MindmapView`, d3) and Mermaid load on
first use.
Never import any of these at module top-level from anything on the startup
path — `Workspace` itself is lazy, prefetched during idle time from
`App.tsx`.

## Plugin table

| Category | Plugin                                                          | Purpose                                                                                    |
| -------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Built-in | commonmark, gfm, listener, cursor, history, clipboard, trailing | base editing; gfm = tables, strikethrough (what the preview draws)                         |
| External | @milkdown/plugin-highlight                                      | Shiki syntax highlighting                                                                  |
| Custom   | exit-code-block-plugin                                          | Mod-Enter exits code blocks                                                                |
| Custom   | placeholder-plugin                                              | empty-document placeholder                                                                 |
| Custom   | example-plugin                                                  | a template's `{{eg}}` lines, muted at the end of that heading's section (never in the doc) |
| Custom   | code-block-view-plugin                                          | language input + copy, the mermaid figure under it                                         |
| Custom   | code-block-active-plugin                                        | is-active class on touched code blocks                                                     |
| Custom   | task-item-plugin                                                | click on the box toggles a task item (gfm keeps only the attr)                             |
| Custom   | list-keymap-plugin                                              | Enter after a checked task starts unchecked; Backspace at an item's start lifts it         |
| Custom   | ime-key-plugin                                                  | a keydown that belongs to the IME reaches no keymap                                        |
| Custom   | input-rule-undo-plugin                                          | Backspace right after `- ` / `1. ` gives the marker back despite trailing                  |
| Custom   | tab-keymap-plugin                                               | Tab / Shift-Tab never leave the editor; in code blocks they indent                         |
| Custom   | table-target-plugin                                             | marks the row and column the table's sheet would act on, while it is up                    |
| Custom   | note-link-plugin                                                | `[[id]]` drawn as its title; says what a `[[` being typed could be                         |
| Custom   | line-rows-plugin                                                | the rows at the line being typed, and their keys; `[[` and `slash-rows` say which          |
| Custom   | text-marks-plugin                                               | bold, italics, strikethrough and code beside the selected words                            |
| Custom   | code-fence-plugin                                               | ` ``` ` opens a block also in a list and after Shift+Enter; one on the last line closes it |
| Custom   | markdown-paste-plugin                                           | Markdown another app wrapped in empty HTML is read as Markdown                             |
| Custom   | cjk-emphasis-plugin                                             | marks that touch Japanese brackets, by the viewer's own rule (`cjk-emphasis.ts`)           |
| Custom   | link-input-rule                                                 | `[words](address)` typed becomes a link                                                    |
| Custom   | hr-selection-plugin                                             | after the `---` rule the cursor lands below the rule, not on it                            |

**Rejected** (do not re-propose): Milkdown's block/tooltip/slash plugins (a
handle beside every block, and a floating box with a look of its own: what they
do is `line-rows-plugin` and `text-marks-plugin` here), code-block component
(CodeMirror ~150KB), indent/upload/image-\*/table-block
(component — not the `gfm` preset)/list-item-block (no need), gfm's
`columnResizingPlugin` (column widths are not Markdown).

## Rules

- **Frontmatter never enters the editor.** Milkdown serializes it back as
  escaped text and corrupts the file. Read/write body only (`note-view.ts`)
- **IME**: Enter during composition belongs to the IME — guard every
  Enter-to-commit with `isImeComposing(e)` (see #102, `SearchField`)
- The title is a textarea (`TitleField`) so that it wraps, and a line break never
  gets into it: Enter and a keyboard's own `insertLineBreak` go to the body, and
  pasted lines are joined with a space
- Autosave: 1s debounce + serialized save chain (`update_draft`); don't refetch
  the note list on every save — once, when editing ends
- Milkdown reports typing 200 ms late. Whatever reads the body as the person leaves
  it goes through `session.settleEdit`, which has the editor report first
- `MarkdownToolbar` (lazy, only while an editor exists) is the format bar, for
  what is hard to type with a finger: over the keyboard on a phone, and nowhere
  else. A computer has the `/`, and at the foot only the mark of the table the
  cursor is in (`TableMark`). List buttons are toggles (`lib/list-commands.ts`):
  the `- ` / `1. ` input rules do not fire reliably through a mobile IME
- A piece of the page that shows what the editor's state is reads it through
  `followState` (`lib/follow-state.ts`)
- Nothing the editor offers has a look of its own: a table's rows and columns
  are a sheet (`TableSheet`), and what a `[[`, or a `/` at the start of a line,
  could be is the rows a `#tag` lists on Scrawl (`FieldRows`), hung at the line
  being typed (`.line-rows`, `lib/line-room.ts`). What selected words can be made
  (`TextMarks`) stands in the same band under them where a pointer is, and first
  on the bar on a phone. A new shape for a line is a row in `lib/slash-rows.ts`
  and a name in both languages (`shapes` in `lib/i18n.ts`, with how it is typed);
  `slashOffer` (`lib/slash.ts`) finds it by either and numbers it
- Whatever takes an Escape in the editor stops it (`stopPropagation`): the page's
  own leaves the writing screen
- The viewer (markdown-it) and the editor (remark) read the same file, so a
  Markdown rule of ours is one function both call. What only one of them reads is
  drawn raw in the other, and the editor saves it escaped
- Key handling order: every `$prose` plugin runs before Milkdown's own keymap,
  so a `$prose` keymap pre-empts a preset key; a `$shortcut` with `priority: 0`
  runs after every preset key and is the place for fallbacks
- Stale async reads: after any await, re-check the selection still points at
  the note you loaded before writing state (see Workspace body loader)
