import {
  createEffect,
  createMemo,
  createSignal,
  flush,
  For,
  lazy,
  Loading,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
  untrack,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation, useNavigate } from "@solidjs/router";
import FootSheet from "../components/FootSheet";
import PickRows from "../components/PickRows";
import SideColumn from "../components/SideColumn";
import QuickJot from "../components/QuickJot";
import CaptureStandIn from "../components/CaptureStandIn";
import {
  isBrowserMock,
  isCaptureKey,
  setStandIn,
  standIn,
  watchCaptured,
} from "../lib/capture-window";
import SyncDetails from "../components/SyncDetails";
import SyncProgressLine from "../components/SyncProgressLine";
import TemplatePicker from "../components/TemplatePicker";
import UndoToast from "../components/UndoToast";
import FirstRunSheet, { firstRunUnseen } from "../components/FirstRunSheet";
import FootLine from "../components/FootLine";
import { foldSheet, sheetStanding } from "../components/SheetPress";
import { createKeyboardInset } from "../lib/keyboard-inset";
import { ShellProvider, useShell } from "../lib/shell";
import { followHand } from "../lib/called-from";
import { watchLeave } from "../lib/leave";
import { watchReturn } from "../lib/return";
import { createSyncState, syncAlertText } from "../lib/sync";
import { applyTheme, theme } from "../lib/theme";
import { locale, t } from "../lib/i18n";
import { createHints } from "../lib/hints";
import {
  isTypingTarget,
  matchesShortcut,
  SHORTCUT_LIST_KEY,
  shortcutLabel,
  isPageEscape,
  startsTypedSearch,
} from "../lib/shortcuts";
import type { ShortcutName } from "../lib/shortcuts";
import { CONNECTION_ROUTE, ROUTES, routeLabel } from "../lib/routes";
import { footPlaces } from "../lib/foot-places";
import { pageRows } from "../lib/key-rows";
import { makeRows } from "../lib/make-rows";
import type { PickRow } from "../lib/pick";
import { inSideColumn } from "../lib/side-list";
import { createSidePeek } from "../lib/side-peek";
import { faultWords, saveLine } from "../lib/state-words";
import { toTop } from "../lib/to-top";
import type { RoutePath } from "../lib/routes";
import { noteRoute, writeRoute } from "../lib/note-route";
import type { FoundNote } from "../lib/search-hits";
import { typedInvoke } from "../lib/commands";
import type { NoteKind, SearchHit, Template } from "../lib/commands";
import { createWidgetLaunch, watchWidgetLaunch } from "../lib/widget-launch";
import { getDeviceSignals, warmLocation } from "../lib/client-context";
import { applyStartFullscreen } from "../lib/fullscreen";
import { loadGlyphs } from "../lib/glyphs";
import { createWide, hasPointer } from "../lib/media";
import { attachGestures } from "../lib/palm-gestures";
import { watchScrolled } from "../lib/scrolled";
import { topLayer } from "../lib/top-layer";

// It measures and draws cards, and most days nothing calls it
const TagMap = lazy(() => import("../components/TagMap"));

/** A screen set to system switches the moment the device setting changes. */
function onSchemeChange(): void {
  if (theme() === "system") {
    applyTheme("system");
  }
}

/** Its stop function arrives later; the one returned here calls whatever has arrived by then. */
function watching(watch: () => Promise<() => void>): () => void {
  let stop: (() => void) | undefined;
  void (async () => {
    stop = await watch();
  })();
  return () => stop?.();
}

/** What the column at the left lists on a screen: its own files, and where it has none the Notes. */
const listedOn = (path: string): string =>
  path === ROUTES.CODEX || path === ROUTES.TEMPLATES ? path : ROUTES.NOTES;

/** Scrawl's own field, on the row at the foot. */
function focusScrawlField(): void {
  requestAnimationFrame(() =>
    document.querySelector<HTMLTextAreaElement>(".foot-slot .capture-input")?.focus(),
  );
}

function Chrome(props: { children?: JSX.Element }): JSX.Element {
  const shell = useShell();
  const location = useLocation();
  const navigate = useNavigate();
  let appRef: HTMLDivElement | undefined;

  const sync = createSyncState(() => shell.refreshData());
  const hints = createHints();

  const media = globalThis.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onSchemeChange);
  onCleanup(() => media.removeEventListener("change", onSchemeChange));

  // A failure is the one thing that interrupts (ADR 0011), and it interrupts with a toast, which
  // passes on its own; the mark at the foot stays. Only an alert speaks, not every status
  createEffect(sync.alertVersion, (version) => {
    if (version > 0) {
      shell.showToast(syncAlertText(sync.status()));
    }
  });

  // Nothing else is called up over a launch: a widget's line is what that launch was for
  createEffect(
    () => sync.status() === "needs-setup",
    (unset) => {
      if (unset && firstRunUnseen() && untrack(shell.sheet) === null) {
        shell.openSheet("first-run");
      }
    },
  );

  const isActive = (path: RoutePath): boolean => location.pathname === path;
  /** The writing screen is up (the URL carries it): nothing floats over the writing hand. */
  const writing = (): boolean => new URLSearchParams(location.search).get("edit") === "1";
  const wide = createWide();

  /** The column at the left was asked for: by the word at the foot, a key, a stroke, a tag. */
  const listAsked = (): boolean => shell.sheet() === "list" || shell.sheet() === "search";
  /** The same column, only looked at by a pointer at the window's edge (`lib/side-peek.ts`). */
  const peek = createSidePeek({
    may: () => shell.sheet() === null && !shell.quickJot() && !shell.paper() && !standIn(),
    inside: inSideColumn,
    // Typed in, or with a sheet of its own up, it does not go for the pointer having left it
    held: () =>
      sheetStanding() ||
      (inSideColumn(document.activeElement) && isTypingTarget(document.activeElement)),
  });
  const listShown = (): boolean => listAsked() || peek.shown();
  const closeList = (): void => {
    peek.close();
    if (listAsked()) {
      shell.closeSheet();
    }
  };
  createEffect(
    () => shell.sheet() !== null || shell.quickJot(),
    (called) => {
      if (called) {
        peek.close();
      }
    },
  );

  /**
   * Lifts the foot over the keyboard where it is wanted while typing: the line holding Scrawl's
   * field, the one-line window, the search's field, and the words of a template.
   */
  const keyboard = createKeyboardInset(
    () =>
      !wide() &&
      (isActive(ROUTES.SCRAWL) ||
        isActive(ROUTES.TEMPLATES) ||
        shell.quickJot() ||
        listShown() ||
        shell.sheet() === "first-run"),
  );

  createEffect(
    () => location.pathname,
    () => {
      // What was called up belongs to the page it was called on. The column is the way between them
      shell.setQuickJot(false);
      if (shell.sheet() !== "list") {
        shell.closeSheet();
      }
    },
    { defer: true },
  );

  const openSearch = (): void => {
    shell.openSheet("search");
    // Drawn now: what is typed next has to land in the field, not wait for it
    flush();
    // Already up with the keys elsewhere: nothing mounts, so nothing would take them back
    document.querySelector<HTMLInputElement>("[data-slot='sidebar-input']")?.focus();
  };

  /** Switching the mode alone would mean "found it, now find it again". */
  const openHit = (hit: SearchHit): void => {
    // The URL points at that one note, or at that day for Scrawl
    if (hit.kind !== "scrawl" && hit.filename) {
      navigate(noteRoute(hit.kind, hit.filename));
    } else {
      navigate(`${ROUTES.SCRAWL}?day=${hit.date}`);
    }
  };

  /** What the map is of, while it is up. */
  const [mapped, setMapped] = createSignal<{ notes: FoundNote[]; tags: string[] }>({
    notes: [],
    tags: [],
  });
  const openMap = (notes: FoundNote[], tags: string[]): void => {
    setMapped({ notes, tags });
    shell.openSheet("map");
  };

  // The glyph registry is read once at startup and again on every signal that
  // the data changed (a sync finishing, and so on). No body has an image written
  // in it anywhere, so without the table `:236p:` shows as plain text
  createEffect(
    () => shell.dataVersion(),
    () => {
      void loadGlyphs();
    },
  );

  /** A sheet's rows and words: whatever is pressed, the sheet has done its work and goes. */
  const thenClose = (rows: PickRow[]): PickRow[] =>
    rows.map((row) => ({
      ...row,
      run: () => {
        shell.closeSheet();
        row.run();
      },
    }));

  /** An empty record of `kind`, opened to write, from whichever screen it was asked for on. */
  const newOf = (kind: NoteKind) => (): void => {
    shell.closeSheet();
    void (async () => {
      let path;
      try {
        path = await typedInvoke("create_draft", {
          body: "",
          tags: [],
          kind,
          client: await getDeviceSignals(),
        });
      } catch {
        shell.showToast(kind === "codex" ? t().codex.createFailed : t().notes.createFailed);
        return;
      }
      shell.refreshData();
      navigate(writeRoute(kind, path.split("/").at(-1)));
    })();
  };

  const newNote = newOf("note");

  const newFrom = (template: Template): void => {
    void (async () => {
      let created;
      try {
        created = await typedInvoke("create_from_template", {
          filename: template.filename,
          // Only the names of the weekdays follow the device's language, and only this side knows it
          locale: locale(),
          client: await getDeviceSignals(),
        });
      } catch {
        shell.showToast(t().templates.createFailed);
        return;
      }
      shell.refreshData();
      navigate(writeRoute("note", created.filename));
    })();
  };

  const make = createMemo(() =>
    makeRows({
      // On Scrawl the line is the field right there
      jot: () => (isActive(ROUTES.SCRAWL) ? focusScrawlField() : shell.setQuickJot(true)),
      note: newNote,
      codex: newOf("codex"),
      template: () => shell.openSheet("templates"),
    }),
  );

  /** A place, by its key. The one you are on is open already: what is left of it is its top. */
  const go = (path: RoutePath): void => {
    peek.close();
    shell.closeSheet();
    if (isActive(path)) {
      toTop(appRef?.querySelector(".scrawl-scroll"));
    } else {
      navigate(path);
    }
  };

  /**
   * A place pressed in the column. Where the column then lists something else it stays, for one of
   * them to be chosen. Scrawl is read whole, so there it is in the way.
   */
  const goFromList = (path: RoutePath): void => {
    if (path === ROUTES.SCRAWL || listedOn(path) === listedOn(location.pathname)) {
      go(path);
      return;
    }
    if (listAsked()) {
      shell.openSheet("list");
    }
    navigate(path);
  };

  /** The word at the foot, pressed or by its key: the column comes, and goes. */
  const pressFoot = (): void => {
    if (listAsked()) {
      closeList();
    } else {
      shell.openSheet("list");
    }
  };

  const syncNow = (): void => {
    void sync.syncNow();
  };

  /** The keys that mean the same on every screen. A note's own are Workspace's (`note-keys.ts`). */
  const keys: readonly [ShortcutName, () => void][] = [
    ["search", openSearch],
    ["find", openSearch],
    ["newNote", newNote],
    ["scrawl", () => go(ROUTES.SCRAWL)],
    ["notes", () => go(ROUTES.NOTES)],
    ["codex", () => go(ROUTES.CODEX)],
    ["settings", () => go(ROUTES.SETTINGS)],
    ["list", pressFoot],
    ["syncNow", syncNow],
  ];

  const runWidgetAction = createWidgetLaunch({
    navigate,
    newNote,
    closeSheet: shell.closeSheet,
    refreshData: () => shell.refreshData(),
    showToast: (text) => shell.showToast(text),
  });

  // ---- the palm: what a finger does on a phone (lib/palm-gestures.ts) ----

  /** A screen in the middle of something: writing over reading, a version compared. */
  const canGoBack = (): boolean => shell.level() !== null;
  /**
   * Whether the word at the foot stands. It does on every screen, Settings and Templates
   * included: it is the way out of them as it is the way in (P8). Under a finger not while
   * writing, since the keyboard has the foot then.
   */
  const footShown = (): boolean =>
    !shell.paper() &&
    !shell.placesAway() &&
    (wide() || ((!writing() || hasPointer()) && !shell.quickJot()));
  /**
   * What failed, in words, or nothing. No state is drawn while all is well: saved and synced is
   * what is expected of the app, and the details say when for whoever asks.
   */
  const fault = (): string | undefined =>
    faultWords(shell.saveState().status, sync.status()) || undefined;

  /** Takes the topmost layer away. False when there was none: the press is the system's then. */
  const peel = (): boolean => {
    const layer = topLayer({
      sheet: sheetStanding() || shell.sheet() !== null || peek.shown(),
      jot: shell.quickJot(),
      paper: shell.paper(),
      level: shell.level() !== null,
    });
    switch (layer) {
      case "sheet": {
        // One raised from the column goes first, and leaves the column up
        if (sheetStanding()) {
          foldSheet();
        } else {
          peek.close();
          shell.closeSheet();
        }
        break;
      }
      case "jot": {
        shell.setQuickJot(false);
        break;
      }
      case "paper": {
        shell.setPaper(false);
        break;
      }
      case "level": {
        shell.level()?.();
        break;
      }
      default: {
        return false;
      }
    }
    return true;
  };

  onSettled(() => {
    const stops: (() => void)[] = [];
    // So the first record does not wait for a position fix, start measuring now if already permitted
    warmLocation();

    // The Settings screen is lazy-loaded, so the window's shape at startup is decided here
    void applyStartFullscreen();

    stops.push(
      followHand(),
      watching(() => watchWidgetLaunch(runWidgetAction)),
      // A line written from outside the app (the OS key's window, a Spotlight link): whatever is
      // on screen rereads, and the app says where the line came from
      watching(() =>
        watchCaptured((captured) => {
          shell.refreshData();
          shell.showToast(
            captured.via === "link" ? t().reach.capturedLink : t().reach.capturedWindow,
          );
        }),
      ),
    );

    // Android's own back (the key, or the system's edge gesture). Left to the WebView it walks the
    // browser history, which knows nothing of a sheet or of the writing over a note read: one back
    // could leave a whole surface. The app module loads on demand: it is Android's alone, and an
    // eager import would carry it into every platform's startup
    if (navigator.userAgent.includes("Android")) {
      stops.push(
        watching(async () => {
          try {
            const { onBackButtonPress, exit } = await import("@tauri-apps/api/app");
            const listener = await onBackButtonPress((press) => {
              if (peel()) {
                return;
              }
              if (press.canGoBack) {
                globalThis.history.back();
              } else {
                void exit(0);
              }
            });
            return () => {
              void listener.unregister();
            };
          } catch {
            // An older shell without the listener keeps the WebView's own back
            return () => {
              // Nothing was registered, so nothing to take off
            };
          }
        }),
      );
    }

    if (appRef) {
      const root = appRef;
      stops.push(
        attachGestures(root, {
          screen: () => ({
            canGoBack: canGoBack(),
            canList: footShown() && !listShown() && shell.sheet() === null,
            sheet: shell.noteState() !== null && !writing(),
          }),
          back: () => shell.backStage()?.() ?? null,
          list: () => shell.openSheet("list"),
          sheet: () => shell.noteState()?.toggleActions(),
          paper: () => shell.setPaper(!shell.paper()),
          wide: {
            active: wide,
            out: () => (shell.sheet() || peek.shown() ? null : shell.level()),
            page: () => root.querySelector<HTMLElement>(".workspace .detail-pane"),
          },
        }),
        watchScrolled(root),
      );
    }

    const onKeyDown = (e: KeyboardEvent): void => {
      hints.keyDown(e);

      // The OS key (38, 67) belongs to the OS in the app; the harness has no OS, so the page
      // answers it itself with the stand-in: up, then the same key sends (or puts it away)
      if (isBrowserMock() && isCaptureKey(e)) {
        e.preventDefault();
        if (!standIn()) {
          setStandIn(true);
          return;
        }
        const field = document.querySelector<HTMLTextAreaElement>(
          ".capture-stand-in .capture-input",
        );
        if (field?.value.trim()) {
          document.querySelector<HTMLButtonElement>(".capture-stand-in .capture-send")?.click();
        } else {
          setStandIn(false);
        }
        return;
      }

      const key = keys.find(([name]) => matchesShortcut(e, name));
      if (key) {
        e.preventDefault();
        key[1]();
        return;
      }
      // It has no modifier, so while typing it passes through as a character
      if (e.key === SHORTCUT_LIST_KEY && !isTypingTarget(e.target)) {
        e.preventDefault();
        shell.openSheet("keys");
        return;
      }
      // Scrawl has no keys of its own. A note's viewer does (e and Enter write), and the window
      // listeners there run in no useful order, so typing does not start a search on it. The key
      // is left alone: its own character is the first one in the field
      if (isActive(ROUTES.SCRAWL) && startsTypedSearch(e) && !shell.sheet()) {
        openSearch();
        return;
      }
      // One layer a press, the same one that a stroke to the right and Android's back take away
      if (isPageEscape(e) && peel()) {
        e.preventDefault();
      }
    };
    globalThis.addEventListener("keydown", onKeyDown);

    // Hide the moment the key is released. Leaving the window (Cmd+Tab) sends no keyup, so blur is watched too
    const onKeyUp = (e: KeyboardEvent): void => hints.keyUp(e);
    const onBlur = (): void => {
      hints.hide();
      peek.close();
    };
    globalThis.addEventListener("keyup", onKeyUp);
    globalThis.addEventListener("blur", onBlur);
    globalThis.addEventListener("pointermove", hints.pointer, { passive: true });
    globalThis.addEventListener("pointermove", peek.move, { passive: true });
    document.documentElement.addEventListener("pointerleave", peek.leave);
    stops.push(
      () => {
        globalThis.removeEventListener("keydown", onKeyDown);
        globalThis.removeEventListener("keyup", onKeyUp);
        globalThis.removeEventListener("blur", onBlur);
        globalThis.removeEventListener("pointermove", hints.pointer);
        globalThis.removeEventListener("pointermove", peek.move);
        document.documentElement.removeEventListener("pointerleave", peek.leave);
      },
      // Coming back is the signal to reread what the CLI, MCP or another device wrote
      // meanwhile, and to pull the other devices' writes in if the user asked (lib/return.ts)
      watching(() =>
        watchReturn(() => {
          shell.refreshData();
          sync.resume();
        }),
      ),
      // Leaving is the mirror image. On Android the process may not come back, so what
      // is still pending is written now, by the screens that hold it
      watching(() =>
        watchLeave(() => {
          // The writes first: a sync that ran before them would leave the last words unsent
          void (async () => {
            await shell.leave();
            sync.leave();
          })();
        }),
      ),
    );

    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  });

  /** ⌘ held is the question the keys answer. Whatever is already open has been asked for first. */
  const keysHeld = (): boolean =>
    hints.visible() &&
    !shell.sheet() &&
    !peek.shown() &&
    !shell.quickJot() &&
    !shell.paper() &&
    !standIn();
  /** The same answer, asked for with ? and left standing. */
  const keysShown = (): boolean => keysHeld() || shell.sheet() === "keys";
  /** The surfaces, and over them what failed: in the column, and with their keys on a sheet. */
  const places = (goTo: (path: RoutePath) => void, withKeys: boolean): PickRow[] =>
    footPlaces({
      at: location.pathname,
      go: goTo,
      keys: withKeys,
      fault: fault(),
      openFault: () => shell.openSheet("sync"),
    });
  const listPlaces = createMemo(() => places(goFromList, false));
  const keyPlaces = createMemo(() => thenClose(places(go, true)));
  /** After the × on the keys: what is asked for from anywhere and is not a place. */
  const keyWords = createMemo(() =>
    thenClose([
      {
        id: "make",
        label: t().make.word,
        icon: "plus",
        aside: shortcutLabel("newNote"),
        run: () => shell.openSheet("make"),
      },
      {
        id: "search",
        label: t().palm.search,
        icon: "magnifying-glass",
        aside: shortcutLabel("search"),
        run: openSearch,
      },
      {
        id: "settings",
        label: t().header.settings,
        icon: "gear-six",
        apart: true,
        aside: shortcutLabel("settings"),
        run: () => go(ROUTES.SETTINGS),
      },
    ]),
  );
  const pageKeys = createMemo(() =>
    thenClose(pageRows({ note: shell.noteState(), list: pressFoot, syncNow })),
  );

  return (
    <div
      class={[
        "app",
        {
          "app--paper": shell.paper(),
        },
      ]}
      ref={appRef}
    >
      <div class="app-column">
        {/* There is no bar at the top on either width: nothing up there is pressed, so nothing
            has to be reached for. A phone's page runs to the top edge and fades there (58) */}
        <main class="app-main">
          <div class="app-route">
            {props.children}
            {/* The whole of the chrome: one word, the same on every screen. The lists, the places,
                the search and a failure are all behind it */}
            <Show when={footShown()}>
              <FootLine
                word={routeLabel(location.pathname)}
                called={listShown()}
                fault={fault()}
                onPress={pressFoot}
                slot={shell.setPlacesSlot}
                lift={keyboard()}
                make={make()}
              />
            </Show>
            {/* The page alone (85). The way back is the same two fingers, or this one word where
                the foot's stood, for a hand that has only one finger free */}
            <Show when={shell.paper()}>
              <div class="foot-row foot-line">
                <button
                  type="button"
                  class="foot-word"
                  title={t().palm.paperHint}
                  onClick={() => shell.setPaper(false)}
                >
                  {t().palm.paperBack}
                </button>
              </div>
            </Show>
          </div>
        </main>
      </div>

      <SyncProgressLine progress={sync.progress()} />

      <Show when={listShown()}>
        <SideColumn
          asked={listAsked()}
          searching={shell.sheet() === "search"}
          places={listPlaces()}
          make={make()}
          onSettings={() => go(ROUTES.SETTINGS)}
          onNote={navigate}
          onHit={openHit}
          onMap={openMap}
          onClose={closeList}
          lift={keyboard()}
        />
      </Show>

      {/* Whatever the foot is asked rises from it on the one sheet, whoever asked */}
      <Switch>
        <Match when={shell.sheet() === "make"}>
          <FootSheet label={t().make.word} lift={keyboard()} onClose={shell.closeSheet}>
            <PickRows rows={thenClose(make())} />
          </FootSheet>
        </Match>
        <Match when={shell.sheet() === "templates"}>
          <TemplatePicker
            lift={keyboard()}
            onPick={(template) => {
              shell.closeSheet();
              newFrom(template);
            }}
            onManage={() => {
              shell.closeSheet();
              navigate(ROUTES.TEMPLATES);
            }}
            onClose={shell.closeSheet}
          />
        </Match>
        <Match when={shell.sheet() === "sync"}>
          <FootSheet label={t().header.sync} lift={keyboard()} onClose={shell.closeSheet}>
            <Show when={saveLine(shell.saveState().status, shell.saveState().at)}>
              {(line) => (
                <p
                  class="sheet-line"
                  data-tone={shell.saveState().status === "failed" ? "danger" : undefined}
                >
                  {line()}
                </p>
              )}
            </Show>
            <SyncDetails sync={sync} onClose={shell.closeSheet} />
          </FootSheet>
        </Match>
        <Match when={shell.sheet() === "first-run"}>
          <FirstRunSheet
            lift={keyboard()}
            onFirstDevice={() => {
              shell.closeSheet();
              navigate(CONNECTION_ROUTE);
            }}
            onClose={shell.closeSheet}
          />
        </Match>
        <Match when={shell.sheet() === "map"}>
          <Loading>
            <TagMap
              notes={mapped().notes}
              tags={mapped().tags}
              onOpen={(route) => {
                shell.closeSheet();
                navigate(route);
              }}
              onClose={shell.closeSheet}
              onError={(message) => shell.showToast(message)}
            />
          </Loading>
        </Match>
        {/* The places with every key on them, what the page itself can be asked first. While ⌘ is
            held it is read, so nothing takes the keys or the pointer from the page */}
        <Match when={keysShown()}>
          <FootSheet
            label={t().library.keys}
            glance={shell.sheet() !== "keys"}
            words={keyWords()}
            onClose={shell.closeSheet}
          >
            <For each={[pageKeys(), keyPlaces()].filter((rows) => rows.length > 0)} keyed={false}>
              {(rows) => (
                <div class="sheet-part">
                  <PickRows rows={rows()} />
                </div>
              )}
            </For>
          </FootSheet>
        </Match>
      </Switch>

      <UndoToast />

      {/* The harness's stand-in for the window the OS key floats over other apps */}
      <Show when={standIn()}>
        <CaptureStandIn onClose={() => setStandIn(false)} />
      </Show>

      <Show when={shell.quickJot()}>
        <QuickJot lift={keyboard()} onClose={() => shell.setQuickJot(false)} />
      </Show>
    </div>
  );
}

export default function AppLayout(props: { children?: JSX.Element }): JSX.Element {
  return (
    <ShellProvider>
      <Chrome>{props.children}</Chrome>
    </ShellProvider>
  );
}
