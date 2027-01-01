/**
 * The table of actions that can be called from the keyboard. The key matching and what the keys'
 * sheet prints after a name (`key-rows.ts`, `foot-places.ts`) are both handed out from here:
 * writing the same "⌘N" in two places leaves a lying key behind when only one of them is fixed.
 *
 * The modifier is spelled ⌘ on macOS and Ctrl elsewhere, but matching accepts both: with
 * an external keyboard or a browser on Android there is no telling which one arrives.
 */

import { isImeComposing } from "./ime";
import { isMacDesktop } from "./platform";

interface Shortcut {
  /** `e.key` lowercased. */
  key: string;
  shift?: boolean;
}

const SHORTCUTS = {
  search: { key: "k" },
  // The same search, by the key every other app has for it
  find: { key: "f" },
  newNote: { key: "n" },
  scrawl: { key: "1" },
  notes: { key: "2" },
  codex: { key: "3" },
  syncNow: { key: "s", shift: true },
  settings: { key: "," },
  // Calls up the places, with the list over them on a wide window's Note and Codex, or puts
  // them away
  list: { key: "\\" },
  // These work on the open note. Workspace takes them, and they can be pressed only
  // while one note is open. ⌘. calls the note's sheet up, or puts it away
  noteActions: { key: "." },
  noteMap: { key: "m", shift: true },
  // ⌘⇧ plus the initial. ⌘Z / ⌘⇧Z (redo) and ⌘I (italic) belong to Milkdown and cannot be
  // taken while the caret is in the always-editable body (#211)
  noteRevert: { key: "r", shift: true },
  // The same sheet with the details (created, updated, surroundings) unfolded
  noteInfo: { key: "i", shift: true },
  // The K of "commit a version". ⇧ separates it from ⌘K (search). Only while a Codex is open
  codexCommit: { key: "k", shift: true },
  // Its versions
  noteHistory: { key: "h", shift: true },
  notePrev: { key: "arrowup" },
  noteNext: { key: "arrowdown" },
} as const satisfies Record<string, Shortcut>;

/** An arrow key's own name does not read. These are the spellings the keys' sheet prints. */
const PRINTED: Partial<Record<string, string>> = {
  arrowup: "↑",
  arrowdown: "↓",
};

export type ShortcutName = keyof typeof SHORTCUTS;

/**
 * The key that opens the list of shortcuts. It carries no modifier, so it is taken only
 * after `isTypingTarget` has said whether something is being typed into.
 */
export const SHORTCUT_LIST_KEY = "?";

/** The name of the modifier key put into the hint text. */
export function modifierLabel(): string {
  return isMacDesktop() ? "⌘" : "Ctrl";
}

/** `⌘⇧S` / `Ctrl+Shift+S`. */
export function shortcutLabel(name: ShortcutName): string {
  const { key, shift = false } = SHORTCUTS[name] as Shortcut;
  const printed = PRINTED[key] ?? key.toUpperCase();
  return isMacDesktop()
    ? `⌘${shift ? "⇧" : ""}${printed}`
    : `Ctrl+${shift ? "Shift+" : ""}${printed}`;
}

export function matchesShortcut(e: KeyboardEvent, name: ShortcutName): boolean {
  const { key, shift = false } = SHORTCUTS[name] as Shortcut;
  return (
    (e.metaKey || e.ctrlKey) &&
    // A combination with ⌥ on it belongs to the OS and the IME. Stealing it breaks input
    !e.altKey &&
    e.shiftKey === shift &&
    e.key.toLowerCase() === key
  );
}

/** Whether a `?` pressed there becomes a character. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true;
  }
  return target.closest('[contenteditable="true"], [contenteditable=""]') !== null;
}

/** Whether the key types a character. A space is left out: it presses what has the focus. */
export function typesCharacter(e: KeyboardEvent): boolean {
  return e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey;
}

/**
 * Whether this key is the first character of a search. Nothing typed is ever stolen: not from
 * a field or the editor, not from a dialog or a menu that has keys of its own, and not from an
 * IME. The caller leaves the event alone, so the character lands in the field it just opened.
 */
export function startsTypedSearch(e: KeyboardEvent): boolean {
  if (!typesCharacter(e) || isImeComposing(e) || isTypingTarget(e.target)) {
    return false;
  }
  return !(e.target instanceof Element && e.target.closest('[role="dialog"], [role="menu"]'));
}

/**
 * Whether an Escape is the page's to answer. One that cancels a conversion is the IME's, and what
 * stands nearer (a field's rows, the marks over chosen words) marks the one it took. ProseMirror's
 * base keymap marks every one pressed in the body, whether or not it did anything (it selects the
 * parent node), so there the mark says nothing: what really takes it there stops it on its way.
 */
export function isPageEscape(e: KeyboardEvent): boolean {
  if (e.key !== "Escape" || isImeComposing(e)) {
    return false;
  }
  const inBody = e.target instanceof Element && e.target.closest(".ProseMirror") !== null;
  return inBody || !e.defaultPrevented;
}
