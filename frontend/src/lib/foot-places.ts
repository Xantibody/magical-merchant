/**
 * What a press on the word at a phone's foot lists (`components/FootLine.tsx`): every place, by
 * its name alone. One order, read from the bottom up, because the thumb is at the bottom: the
 * three surfaces, then what is asked for less and less often.
 */

import { t } from "./i18n";
import { ROUTES, routeLabel } from "./routes";
import type { RoutePath } from "./routes";

export interface FootPlace {
  id: string;
  label: string;
  /** The screen you are on. */
  here?: boolean;
  /** Not a place: what could not be saved or synced, and the way to its details. */
  fault?: boolean;
  run: () => void;
}

export interface FootPlaceDeps {
  /** The route's path. */
  at: string;
  go: (path: RoutePath) => void;
  /** Scrawl's calendar. A day is a place in the journal, so it is listed among them. */
  toDate: () => void;
  /** What failed, in words. Absent while all is well: a state that needs nothing says nothing. */
  fault?: string;
  openFault: () => void;
}

export function footPlaces(deps: FootPlaceDeps): FootPlace[] {
  const place = (path: RoutePath): FootPlace => ({
    id: path,
    label: routeLabel(path),
    here: deps.at === path,
    run: () => deps.go(path),
  });
  return [
    ...(deps.fault
      ? [{ id: "fault", label: deps.fault, fault: true, run: () => deps.openFault() }]
      : []),
    place(ROUTES.SETTINGS),
    place(ROUTES.TEMPLATES),
    { id: "date", label: t().capture.menuDate, run: () => deps.toDate() },
    place(ROUTES.BROWSE),
    place(ROUTES.CODEX),
    place(ROUTES.NOTES),
    place(ROUTES.SCRAWL),
  ];
}
