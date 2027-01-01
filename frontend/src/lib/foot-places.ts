/**
 * The three surfaces, by name alone, the first of them lowest, where the thumb is: at the foot of
 * the column at the left (`components/SideColumn.tsx`), and with their keys while ⌘ is held.
 * Settings, the search and what can be made are not places; they are marks beside them.
 */

import type { PickRow } from "./pick";
import { ROUTES, routeLabel } from "./routes";
import type { RoutePath } from "./routes";
import { shortcutLabel } from "./shortcuts";
import type { ShortcutName } from "./shortcuts";

export interface FootPlaceDeps {
  /** The route's path. */
  at: string;
  go: (path: RoutePath) => void;
  /** Whether each says its key: only while ⌘ is held (`lib/hints.ts`). */
  keys: boolean;
  /** What failed, in words. Absent while all is well: a state that needs nothing says nothing. */
  fault?: string;
  openFault: () => void;
}

const PLACES: readonly { path: RoutePath; key: ShortcutName }[] = [
  { path: ROUTES.CODEX, key: "codex" },
  { path: ROUTES.NOTES, key: "notes" },
  { path: ROUTES.SCRAWL, key: "scrawl" },
];

export function footPlaces(deps: FootPlaceDeps): PickRow[] {
  const places = PLACES.map(
    ({ path, key }): PickRow => ({
      id: path,
      label: routeLabel(path),
      aside: deps.keys ? shortcutLabel(key) : undefined,
      here: deps.at === path,
      run: () => deps.go(path),
    }),
  );
  return deps.fault
    ? [{ id: "fault", label: deps.fault, tone: "danger", run: deps.openFault }, ...places]
    : places;
}
