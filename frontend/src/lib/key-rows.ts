/**
 * What a wide window's boards list (`components/KeyPanel.tsx`): everything that can be done from
 * here, in words, each with the key that does it too. The places come out of the word at the foot
 * when it is pressed, and both boards while ⌘ is held (`lib/hints.ts`), so a key is learned where
 * the thing it does is named and nothing of it stays on the page.
 */

import { t } from "./i18n";
import { ROUTES, routeLabel } from "./routes";
import type { RoutePath } from "./routes";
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
