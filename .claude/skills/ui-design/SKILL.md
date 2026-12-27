---
name: ui-design
description: UI component patterns, design tokens, layout and mobile conventions for the Tauri app. Use when creating or modifying any UI component, CSS, or view.
---

# UI & Design System

## Tokens — never hardcode

All colors go through the `--app-*` tokens in `styles/base.css` (built on
Open Props, with a dark theme via `:root[data-theme="dark"]`):

- Surfaces: `--app-surface`, `--app-surface-2`, `--app-sidebar`, `--app-input-bg`
- Text: `--app-text`, `--app-text-muted` (prose that accompanies, dates),
  `--app-text-faint` (labels, icons). Two helper steps, no third
- Lines: `--app-border` (controls), `--app-hairline` (rails, day separators),
  `--app-text-hint` (marks only; never words, despite the name)
- Accent: `--app-accent`, `--app-accent-soft` (chips, selected rows),
  `--app-on-accent` (words and icons on a filled accent), `--app-focus` (the
  keyboard focus ring, below)
- Elevation: `--shadow-pop` is the only shadow, and a box wearing it has no border.
  A toast has no shadow; a focus ring is not elevation
- Status: `--app-ok`, `--app-danger` (words and marks; a button fills with
  `--app-danger-fill` and writes `--app-on-danger`), `--app-undo`, toast pair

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
  popover.css, palette.css…); shared primitives live in base.css
  (`.popover`, `.icon-button`, `.button-primary/secondary`)
- Icons: Phosphor SVGs through `<Icon name size />`; register new names in
  `components/Icon.tsx`
- Popovers hang from `.popover-anchor--*` fixed anchors and **close
  themselves**: wrap the panel in `components/Popover.tsx` and hand
  `shell.togglePopover(name, e.currentTarget)` the button. AppLayout has no
  central outside-click handler any more. Forget the
  trigger element and the popover folds on its own button — the pointerdown
  that opened it counts as "outside"
- **Kobalte (`@kobalte/core`) only from a lazy route chunk** (`Workspace`,
  `Settings`). Its first component costs ~27 KB gzip; importing one from
  `AppLayout` or any eager module puts that in the startup bundle. What an eager
  module needs is the browser's own (`<dialog>` in `PromoteDialog.tsx`) or a few
  lines (`Popover.tsx`). An entrance animation on a Kobalte panel goes on
  `[data-expanded]` — an ungated `animation` on the panel makes its presence
  logic wait forever to unmount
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

1. Memo/editor area always occupies the full remaining space
2. Minimal chrome — actions hidden until hover (PC) / revealed on touch
3. Content columns cap at ~640–680px and center
4. A wide window is one page parted by one line: the list on its left where
   there is one (`--list-w`), the page on its right, and one word at the foot of
   the list's column. No bar, no box round a pane, no second surface colour. What
   can be done from here is a row on a board (`lib/key-rows.ts`,
   `components/KeyPanel.tsx`) that the word or a held ⌘ calls: a new action gets a
   row there, not a button on the page. A phone draws the same line under a day
   and a month heading and over its foot
5. One way to each thing. A place is changed in one spot, a record is made
   from the ring, search has one field per screen: before adding a control,
   find the one that already does the job
6. A control keeps its place from one screen to the next. The word at the lower
   left, a phone's marks at the lower right and a wide window's line stand at the
   same spot on every
   screen (`styles/layout.test.ts`); what a screen adds goes in the room
   between them
7. Bottom docks (`capture-dock`, now only Scrawl's select-mode bar) float; the
   scroll area pads its bottom so content never hides under them

## Mobile (max-width: 767px)

- **What is on the screen is what was written.** The bright text is the
  writer's own; a tool, a date, a count or a state is not drawn until it is
  called. Keep the information and take it off the page: the press that says it
  is on the record itself, in the note's sheet (`…`), or behind the word at the
  foot. What goes well is never announced; what failed is
- No header: the page runs to the top edge, and everything pressed is at the
  foot — one word at the lower left (`components/FootLine.tsx`), the page's
  marks at the lower right, no box or shadow round either (`styles/foot.css`)
- One pane at a time; a level's way back is that same word, reading ‹ (a stroke
  to the right and Android's back do the same); hit targets ≥ 44px
- A popover opens beside the control that opened it (`lib/popover-place.ts`),
  not at a fixed place: the controls are at the foot, so it opens upward
- A control drawn smaller than that keeps its look and takes the rest as a box
  that paints nothing: add it to the list in `layout.css`, and keep its
  neighbours far enough apart that the boxes meet (`styles/hit-area.test.ts`)
- Safe areas come from `--safe-top` / `--safe-bottom` (set once in base.css —
  never use `env()` directly, tests can't fix it)
- Keyboard: expect the visual viewport to shrink; bottom docks must stay
  visible above the keyboard

## Priority checklist before merging

1. **Simple** — can it be simpler? does it add visible chrome?
2. **Lightweight** — deps, DOM nodes, lazy-load anything heavy
3. **Stylish** — tokens everywhere, intentional spacing
