/**
 * What a wide window's boards list (`components/KeyPanel.tsx`): everything that can be done from
 * here, in words, each with the key that does it too. The places come out of the word at the foot
 * when it is pressed, and both boards while ⌘ is held (`lib/hints.ts`), so a key is learned where
 * the thing it does is named and nothing of it stays on the page.
 */

import { t } from "./i18n";
import { ROUTES, routeLabel } from "./routes";
import type { RoutePath } from "./routes";
import type { NoteState } from "./shell";
import { shortcutLabel } from "./shortcuts";
import type { ShortcutName } from "./shortcuts";

export interface KeyRow {
  id: string;
  label: string;
  /** The key as it is printed, or nothing where a row has none. */
  key: string;
  /** The place you are on. */
  here?: boolean;
  /** A row that says how things stand rather than does something. Failed, it asks for a press. */
  tone?: "quiet" | "failed";
  run: () => void;
}

export interface PlaceRowDeps {
  /** The route's path. */
  at: string;
  go: (path: RoutePath) => () => void;
  search: () => void;
  newNote: () => void;
  /** The save and the sync in words (`stateWords`). */
  state: { words: string; failed: boolean };
  openState: () => void;
}

/** Settings and Templates are one step further, in the empty search field with every other place. */
const PLACES: readonly { path: RoutePath; key: ShortcutName }[] = [
  { path: ROUTES.SCRAWL, key: "scrawl" },
  { path: ROUTES.NOTES, key: "notes" },
  { path: ROUTES.CODEX, key: "codex" },
];

/** The board over the foot's word, in groups a line parts. */
export function placeRows(deps: PlaceRowDeps): KeyRow[][] {
  const place = (path: RoutePath, key: ShortcutName): KeyRow => ({
    id: path,
    label: routeLabel(path),
    key: shortcutLabel(key),
    here: deps.at === path,
    run: deps.go(path),
  });
  return [
    PLACES.map(({ path, key }) => place(path, key)),
    [
      place(ROUTES.BROWSE, "browse"),
      { id: "search", label: t().palm.search, key: shortcutLabel("search"), run: deps.search },
    ],
    [
      {
        id: "new-note",
        label: t().palette.newNote,
        key: shortcutLabel("newNote"),
        run: deps.newNote,
      },
    ],
    [
      {
        id: "state",
        label: deps.state.words,
        key: "",
        tone: deps.state.failed ? "failed" : "quiet",
        run: deps.openState,
      },
    ],
  ];
}

export interface PageRowDeps {
  /** The open note, or null while there is none. */
  note: NoteState | null;
  /** The list beside the page, or null where none stands. */
  list: { tucked: boolean; toggle: () => void } | null;
}

/** What the open note can be asked for right now. */
function noteRows(note: NoteState): KeyRow[] {
  const codex = note.kind === "codex";
  const rows: KeyRow[] = [];
  if (note.writing) {
    rows.push({ id: "done", label: t().viewer.done, key: "Esc", run: note.done });
  } else if (!note.comparing) {
    // Comparing, the page is a version's: it is read, not written
    rows.push({ id: "write", label: t().viewer.write, key: "E", run: note.write });
  }
  rows.push({
    id: "map",
    label: t().notes.map,
    key: shortcutLabel("noteMap"),
    run: note.toggleMap,
  });
  // The panel does not open over writing
  if (!note.writing) {
    rows.push({
      id: "about",
      label: codex ? t().codex.about : t().notes.about,
      key: shortcutLabel("noteActions"),
      run: note.togglePanel,
    });
  }
  if (codex) {
    rows.push({
      id: "history",
      label: t().codex.history,
      key: shortcutLabel("noteHistory"),
      run: note.toggleHistory,
    });
  }
  return rows;
}

/** The two actions that are there only while they would do something. */
function keepRows(note: NoteState): KeyRow[] {
  const rows: KeyRow[] = [];
  if (note.canCommit) {
    rows.push({
      id: "commit",
      label: t().codex.commit,
      key: shortcutLabel("codexCommit"),
      run: note.commit,
    });
  }
  if (note.canRevert) {
    rows.push({
      id: "revert",
      label: t().notes.revert,
      key: shortcutLabel("noteRevert"),
      run: note.revert,
    });
  }
  return rows;
}

/** The board over the page's corner: the note itself, then the list beside it. */
export function pageRows({ note, list }: PageRowDeps): KeyRow[][] {
  const groups = note ? [noteRows(note), keepRows(note)] : [];
  if (list) {
    groups.push([
      {
        id: "list",
        label: list.tucked ? t().palm.listOut : t().palm.listTuck,
        key: shortcutLabel("sidebar"),
        run: list.toggle,
      },
    ]);
  }
  return groups.filter((group) => group.length > 0);
}
