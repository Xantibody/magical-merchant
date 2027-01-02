---
name: ui-design
description: UI component patterns, design tokens, layout and mobile conventions for the Tauri app. Use when creating or modifying any UI component, CSS, or view.
---

# UI & Design System

## Tokens — never hardcode

All colors go through the `--app-*` tokens in `styles/base.css` (built on
Open Props, with a dark theme via `:root[data-theme="dark"]`):

- Surfaces: `--app-surface` (the page), `--app-surface-2` (code), `--app-side`
  (the column at the left) and `--app-side-here` (the row in it that you are on, or
  that Enter opens), `--app-board` (whatever is called up over the page, and the cards of a map) and
  `--app-board-here` (the row on it under the pointer or the keys). Nothing else
  has a ground of its own
- Text: `--app-text`, `--app-text-muted` (prose that accompanies, dates),
  `--app-text-faint` (labels, keys). Two helper steps, no third
- Lines, never words: `--app-rule` (between two things read apart: the parts of a
  sheet, one day and the next), `--app-hairline`
  (inside one thing: a table's cells), `--app-border` (in the prose: a quote's
  bar, a check box; on a map: the edge of a card, the dots of the ground)
- Accent: `--app-accent` (a mark: a bar, a filled check), `--app-accent-soft`
  (a highlight), `--app-focus` (the keyboard focus ring, below). No fill carries
  words: there is no filled button, and bold says which
- Elevation: `--shadow-pop` is the only shadow, and its ring is the only edge: worn
  by the board, by what a hand moves (the page under a finger, the scrubber's
  thumb, a card of a map) and by the one-line window. A toast is parted by its dark ground
- Status: `--app-ok`, `--app-danger` (words and marks), `--app-undo`, toast pair

A token nothing reads fails `styles/tokens.test.ts`: take it out with its last use.

Helper text is 13px, a stamp, count or key 12px, and nothing is smaller
(`styles/polish.test.ts`).

The keyboard focus is one ring: `:focus-visible` in base.css draws 2px of
`--app-focus` 2px outside the control. A text field, and a row that sits flush
in a list, take it inside (`outline-offset: -2px`); a surface adds nothing but
that offset (`styles/focus.test.ts`).

Spacing/typography/radius use Open Props (`var(--size-*)`, `var(--radius-*)`,
`var(--font-*)`). New colors: extend the token block, don't inline hex.

## Structural conventions

- One CSS file per surface in `styles/` (scrawl.css, workspace.css,
  settings.css…); what every sheet is made of is foot-sheet.css, the row at the
  foot foot.css, and the column at the left side-column.css
- Every element starts from `styles/reset.css`, the app's own and not a
  library's: its box, no margin, no border, and how words, code, pictures and
  fields behave. It gives no element a type size or a colour of its own, and it
  never asks the OS for its scheme, so a size set on a page reaches every word
  in it and a colour is the theme's. What an element looks like is said by a
  class in the sheet of its surface, not there
- **Take a component that is already good before drawing one.** Look in Solid UI
  first (solid-ui.com, MIT, its "nova" style): `components/ui/sidebar.tsx` is one
  of theirs. To take another:
  1. Copy its file to `components/ui/<name>.tsx`, beside the `LICENSE` they all
     came under. Keep its parts' names and its `data-slot`s; leave out the
     parts nothing here draws
  2. Write its classes out in `class={[…]}` instead of `cn` / `cva`. Tailwind reads
     that directory and no other; a colour it names is given one of the app's
     tokens in `styles/ui.css`. Tailwind's reset is off, so a `<button>` or a
     list says its own `border-none`, `p-0`
  3. Take out `@ui-sdk/solid` where the page can do what it did. gzip, on
     2026-12-31: a button and a field 20 KB, a command list 40 KB, a dialog 62 KB,
     a drawer 64 KB, over a startup of 38 KB. Where it is worth it, behind a `lazy`
  4. Wrap it once, in a component named for what it is here (`SideButton`,
     `SideColumn`); screens draw that, not the parts
- The app's own CSS stays plain: no utility class outside `components/ui/`
- **A mark only for what everybody knows as one** (×, a glass, ＋, a gear, a
  pencil, a copy, a check, a tag, a bin, ‹, …): `MARKS` in `lib/icons.ts`, Phosphor
  regular. A mark stands on the row at the foot, or on the line under a record or a
  title, with others of its kind (`FootMark`, 22px), never in a column and never
  beside its own word; its name is its `aria-label`. Only the ‹ has a word, where you
  are, the glass a field, and the caret the word that brings a board. Anything a
  picture cannot say is a word. The other icons
  (`ICONS`) are the notation on the writing bar and the small ones in a line: × and
  ＋ on a note's tags
- **What it is for decides where it comes out.** What leads from one thing to
  another is the column at the left (`components/SideColumn.tsx`), and a screen
  only hands it its files: `shell.setList(() => ({ rows, make }))`, a `SideRow` each
  (`lib/side-list.ts`). What is done with a thing: one line under what was pressed,
  in the page (`components/Under.tsx`, its marks and words with `FootActions`; a
  `PickRow` with `choices` and `open` does it by itself). What is read or chosen
  apart from the page: a sheet. What a screen is in the middle of (writing,
  comparing, choosing) has a level, `shell.setLevel(back)`
- **What is called up is one sheet** (`components/FootSheet.tsx`), and what
  is on it is one of these: a row to press (`PickRows`, a `PickRow` each:
  `aside` at the right, `on`, `here`, `tone`, `hold`), words side by side to
  choose from (`Choices`), a plain sentence (`<p class="sheet-line">`), a field
  (`SheetField`). What goes on from there stands on its last line (`words`), after
  the × a phone has. Where it stands is its own affair: a wide window has it beside
  what was pressed (`lib/called-from.ts`), a phone from the foot. Give it a
  name in `shell.tsx`'s `SheetName`, call it with `shell.openSheet(name)`; the
  shell holds the one that is up, its Escape and its veil, so a sheet never closes
  itself. What comes out under a row has a name there too, so there is one at a time
- **Whatever lies over the page wears `.board`** (`styles/foot-sheet.css`), the
  Dropdown Menu of Solid UI in this app's tokens, and stands where the hand is: a
  list for a field goes in a `.over-field` inside the field's `.under-board`, one
  under a word of the search in a `.side-narrow-board` inside that word's, one in
  the body at the word (`lineRoom` and `keepIn` in `lib/line-room.ts` keep it in
  sight). Its rows are `FieldRows` in all of them. It never takes the focus from
  what is typed in
- **Esc is one step back** and the shell's (`peel` in `AppLayout.tsx`, over
  `lib/top-layer.ts`). What needs an Escape of its own calls `preventDefault` on
  it, and `stopPropagation` too from inside the editor, or the page goes a step
  back on the same press
- **What can be done with a record or a note is on the line under it**
  (`ScrawlActions`, `NoteActions`), and with a template or a glyph on its sheet
  (`components/ThingSheet.tsx`: title, `facts`, `rows`). A new action is one
  `PickRow` (`lib/note-rows.ts` for a note), there only while pressing it would do
  something; give it an `icon` only when it is in `MARKS`, and it stands with the
  marks by itself. On a sheet, say what it does to the thing (`does`: "keeps",
  "turns" into another, "changes") and the line between the parts follows
- A second look for something that has one fails `one-look.test.ts` by name: a
  button in a class of its own, a `<dialog>`, a listbox, another icon. Add to
  its lists only what no row can be. A better component takes the place of the old
  one everywhere, or it is a second look
- **This is Solid 2**, and what is known of Solid 1 is wrong in places:
  - A signal reads as its **old value until the flush** after the event. What is
    set and then decided on in the same breath goes in a plain variable
    (`lib/sync.ts`, `note-buffer.ts`'s `written`); what is set and then measured
    on the page needs `flush()` between, in an event handler only
  - `createEffect(compute, apply)`: only the compute half is tracked, and apply
    returns its own cleanup. **`onCleanup` must not write a signal** (it throws in
    development): put it back from the effect that set it, or from `onSettled`
  - A read that repeats is `createAside` / `createDeferred` (the old answer stays
    until the new one lands). An async `createMemo` holds every write of that
    moment until it lands, so it is for a read that happens once
  - Tests press with `fireEvent` (drawn before it returns, `test-setup.ts`) and
    drive state through `landing(…)` (`test-landing.ts`); a bare `.click()` or
    `dispatchEvent` returns before anything is drawn
- Toasts go through `shell.showToast(text, undo?)`; destructive actions get a
  5s undo tombstone (see Workspace.remove) rather than a confirm dialog
- Comments in code explain _why_, in English (`just comments` rejects Japanese)
- **No user-visible string is written inline.** Add it to both tables in
  `lib/i18n.ts` and read it with `t()` — inside JSX or a memo, so switching
  the language redraws. Sentences with numbers are functions, not templates.
  Tests run in Japanese (`src/test-setup.ts`); say `setLocale("en")` to see
  the other side

## Layout rules

1. **What is open is the page and one word at the foot.** No bar, no line, no box
   round a pane, no shadow on it. The way to everything else is the column that word
   calls, and what can be done comes out under what it is done to, when that is
   pressed. A new action gets a place there, not a button on the page at rest
2. **Every word starts at the left edge** (`--gutter`), on both widths. What
   belongs to a word (its key, its date, what it is set to) follows it a step
   quieter, and on a board stands at its right; nothing is put in the middle. The
   one column at the right of a page is `.row-side`, 48px wide and read from its own
   left: which of Note and Codex a row is where they are mixed, and that a switch is
   on. A row's own ground stands 8px out past its words. A screen whose words are
   not a column of text says why in `styles/polish.test.ts`
3. **"This one" is bold** on a sheet and in the page (the choice that holds, the
   row whose sheet is up), and in the column a ground of its own. Nothing else is
   bold but a title and the word at the foot
4. The page is `--page-w` (640px) in the middle of a wide window and all of a
   phone; a board is as wide as its rows, from `--sheet-w` to 400px, and as wide as
   a page for a note raised over another; the column is 240px of a wide window, and
   318px of a phone. Rows are 32px on a wide window, 44px or more on a phone
5. One way to each thing. A place is changed in one spot, a record is made from
   ＋, and there is one search: before adding a control, find the one that
   already does the job. A row opens what it names, and a tag pressed looks for
   what else carries it (`lib/tag-press.ts`), wherever either is
6. A control keeps its place from one screen to the next (`styles/layout.test.ts`),
   and what is always there is never moved by what was used last
7. The page does not move for what stands over it, and nothing wears the focus
   ring before a key is pressed

## Mobile (max-width: 767px)

- **What is on the screen is what was written.** The bright text is the
  writer's own; a tool, a date, a count or a state is not drawn until it is
  called. Keep the information and take it off the page: it is under the thing when
  that is pressed, or behind the word at the foot. What goes well is never announced; what
  failed is
- No header: the page runs to the top edge, and everything pressed is at the
  foot — one word at the lower left (`components/FootLine.tsx`), and the few
  things the screen is for right after it (`styles/foot.css`)
- Hit targets ≥ 44px
- A control drawn smaller than that keeps its look and takes the rest as a box
  that paints nothing: add it to the list in `layout.css`, and keep its
  neighbours far enough apart that the boxes meet (`styles/hit-area.test.ts`)
- Safe areas come from `--safe-top` / `--safe-bottom` (set once in base.css —
  never use `env()` directly, tests can't fix it)
- Keyboard: expect the visual viewport to shrink; the foot and a sheet's own
  field ride on it (`lift`, `lib/keyboard-inset.ts`)

## Priority checklist before merging

1. **Simple** — can it be simpler? does it add visible chrome?
2. **Lightweight** — deps, DOM nodes, lazy-load anything heavy
3. **Stylish** — tokens everywhere, intentional spacing
