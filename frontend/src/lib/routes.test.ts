import { flush } from "solid-js";
import { describe, it, expect, afterEach } from "vitest";
import { setLocale } from "./i18n";
import { HIT_ROUTES, MODE_LABELS, ROUTES, routeLabel, settingsPage } from "./routes";

// The three surfaces are named in the order a record ripens: Scrawl (scribbled down) ->
// Note (one document) -> Codex (a document that keeps being added to). They are proper
// nouns, so both languages keep them in Latin letters (#255)
describe("surface names", () => {
  it("calls the capture journal Scrawl, the workspace Note, the growing document Codex", () => {
    expect(MODE_LABELS[ROUTES.SCRAWL]).toBe("Scrawl");
    expect(MODE_LABELS[ROUTES.NOTES]).toBe("Note");
    expect(MODE_LABELS[ROUTES.CODEX]).toBe("Codex");
  });

  it("names a record found by the surface it lives on", () => {
    expect(MODE_LABELS[HIT_ROUTES.scrawl]).toBe("Scrawl");
    expect(MODE_LABELS[HIT_ROUTES.note]).toBe("Note");
    expect(MODE_LABELS[HIT_ROUTES.codex]).toBe("Codex");
  });
});

// The word at the foot names the page it stands on. An English "Settings" on a Japanese screen
// would disagree with pages whose own headings are translated
describe("routeLabel", () => {
  afterEach(() => setLocale("ja"));

  it("names every other page by the title it gives itself, in the reader's language", () => {
    expect(routeLabel(ROUTES.SETTINGS)).toBe("設定");
    expect(routeLabel(ROUTES.TEMPLATES)).toBe("テンプレート");

    setLocale("en");
    flush();
    expect(routeLabel(ROUTES.SETTINGS)).toBe("Settings");
    expect(routeLabel(ROUTES.TEMPLATES)).toBe("Templates");
  });

  it("keeps the three surfaces' names in either language", () => {
    for (const lang of ["ja", "en"] as const) {
      setLocale(lang);
      flush();
      expect(routeLabel(ROUTES.SCRAWL)).toBe("Scrawl");
      expect(routeLabel(ROUTES.NOTES)).toBe("Note");
      expect(routeLabel(ROUTES.CODEX)).toBe("Codex");
    }
  });

  it("reads a path no route knows as Scrawl, where the app falls back to", () => {
    expect(routeLabel("/nowhere")).toBe("Scrawl");
  });
});

// The sync popover's "open Settings" used to land on the general page, one tap short of
// the sync page it was talking about. The page rides on the URL so a link can name it
describe("settingsPage", () => {
  it("names the page in the query so Settings opens on it", () => {
    expect(settingsPage("sync")).toBe("/settings?page=sync");
  });
});
