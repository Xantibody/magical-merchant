import type { HitKind } from "./commands";
import { t } from "./i18n";

export const ROUTES = {
  SCRAWL: "/",
  NOTES: "/notes",
  CODEX: "/codex",
  SETTINGS: "/settings",
  TEMPLATES: "/templates",
} as const;

export type RoutePath = (typeof ROUTES)[keyof typeof ROUTES];

/** What `?ask=` says to Settings to have the bucket's sheet raised as soon as it is there. */
export const CONNECTION_ASKED = "connection";

/** Where a bucket is connected, from whichever screen found that there is none. */
export const CONNECTION_ROUTE = `${ROUTES.SETTINGS}?ask=${CONNECTION_ASKED}`;

/** The three surfaces, the only screens whose name is a proper noun. */
type SurfaceRoute = typeof ROUTES.SCRAWL | typeof ROUTES.NOTES | typeof ROUTES.CODEX;

// The three surfaces are proper nouns, so they are not translated (#255). Every other
// screen is a page with a title in the string table; `routeLabel` names those
export const MODE_LABELS: Record<SurfaceRoute, string> = {
  [ROUTES.SCRAWL]: "Scrawl",
  [ROUTES.NOTES]: "Note",
  [ROUTES.CODEX]: "Codex",
};

/**
 * The name of the screen at `path`, for a phone's folded bar and the pages' large names. A
 * surface keeps its proper noun; any other page takes the title its own heading reads, so the
 * bar and the page say the same word. Call it inside JSX so switching the language redraws. A
 * path no route knows reads as Scrawl.
 */
export function routeLabel(path: string): string {
  switch (path) {
    case ROUTES.SETTINGS: {
      return t().settings.title;
    }
    case ROUTES.TEMPLATES: {
      return t().templates.title;
    }
    case ROUTES.NOTES: {
      return MODE_LABELS[ROUTES.NOTES];
    }
    case ROUTES.CODEX: {
      return MODE_LABELS[ROUTES.CODEX];
    }
    default: {
      return MODE_LABELS[ROUTES.SCRAWL];
    }
  }
}

/** The surface a record kind lives on. */
export const HIT_ROUTES: Record<HitKind, SurfaceRoute> = {
  scrawl: ROUTES.SCRAWL,
  note: ROUTES.NOTES,
  codex: ROUTES.CODEX,
};

/**
 * What a row says it is, in a list that holds more than one kind. A line of Scrawl is what such a
 * list is made of, so it says nothing.
 */
export function kindWord(kind: HitKind): string | undefined {
  return kind === "scrawl" ? undefined : MODE_LABELS[HIT_ROUTES[kind]];
}
