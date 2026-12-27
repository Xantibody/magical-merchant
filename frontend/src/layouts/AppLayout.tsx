import {
  createEffect,
  createMemo,
  flush,
  Match,
  onCleanup,
  onSettled,
  Show,
  Switch,
} from "solid-js";
import type { JSX } from "@solidjs/web";
import { useLocation, useNavigate } from "@solidjs/router";
import CommandPalette from "../components/CommandPalette";
import FootSheet from "../components/FootSheet";
import PickRows from "../components/PickRows";
import SearchField from "../components/SearchField";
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
import FirstRunCard from "../components/FirstRunCard";
import FootLine from "../components/FootLine";
import { foldSheet, sheetStanding } from "../components/SheetPress";
import { createKeyboardInset } from "../lib/keyboard-inset";
import { ShellProvider, useShell } from "../lib/shell";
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
  startsTypedSearch,
} from "../lib/shortcuts";
import type { ShortcutName } from "../lib/shortcuts";
import { ROUTES, routeLabel, settingsPage } from "../lib/routes";
import { footPlaces } from "../lib/foot-places";
import { pageRows } from "../lib/key-rows";
import { makeRows } from "../lib/make-rows";
import type { PickRow } from "../lib/pick";
import { faultWords, saveLine } from "../lib/state-words";
import { toTop } from "../lib/to-top";
import type { RoutePath } from "../lib/routes";
import { noteRoute, writeRoute } from "../lib/note-route";
import { typedInvoke } from "../lib/commands";
import type { NoteKind, SearchHit, Template } from "../lib/commands";
import { paletteScopeAt } from "../lib/search-scope";
import { commandRows, shellCommands } from "../lib/shell-commands";
import { createWidgetLaunch, watchWidgetLaunch } from "../lib/widget-launch";
import { getDeviceSignals, warmLocation } from "../lib/client-context";
import { applyStartFullscreen } from "../lib/fullscreen";
import { loadGlyphs } from "../lib/glyphs";
import { createWide } from "../lib/media";
import { attachGestures } from "../lib/palm-gestures";
import { watchScrolled } from "../lib/scrolled";
import { systemBackStep } from "../lib/system-back";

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

/** Scrawl's own field, on the row at the foot. */
function focusScrawlField(): void {
  requestAnimationFrame(() =>
    document.querySelector<HTMLTextAreaElement>(".foot-slot .capture-input")?.focus(),
  );
}

/** Where the page draws its list while a wide window's places are up (`Workspace`). */
function ListPlace(): JSX.Element {
  const shell = useShell();
  onSettled(() => () => shell.setListSlot());
  return <div class="foot-sheet-list" ref={shell.setListSlot} />;
}

function Chrome(props: { children?: JSX.Element }): JSX.Element {
  const shell = useShell();
  const location = useLocation();
  const navigate = useNavigate();

  const sync = createSyncState(() => shell.refreshData());
  const hints = createHints();

  const media = globalThis.matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onSchemeChange);
  onCleanup(() => media.removeEventListener("change", onSchemeChange));

  // A failure is the one thing that interrupts (ADR 0011). A toast passes on its own where the
  // popover stood over the page; the mark at the foot stays. Only an alert speaks, not every status
  createEffect(sync.alertVersion, (version) => {
    if (version > 0) {
      shell.showToast(syncAlertText(sync.status()));
    }
  });

  const isActive = (path: RoutePath): boolean => location.pathname === path;
  /** The writing screen is up (the URL carries it): nothing floats over the writing hand. */
  const writing = (): boolean => new URLSearchParams(location.search).get("edit") === "1";
  const wide = createWide();
  /**
   * Lifts what is typed into at the foot over the keyboard: the line holding Scrawl's field, the
   * one-line window, and the search field, which lies at the foot too.
   */
  const keyboard = createKeyboardInset(
    () => !wide() && (isActive(ROUTES.SCRAWL) || shell.quickJot() || shell.searchSeed() !== null),
  );

  createEffect(
    () => location.pathname,
    () => {
      // What was called up belongs to the page it was called on
      shell.setQuickJot(false);
      shell.closeSheet();
    },
    { defer: true },
  );

  /**
   * If tags are chosen on the Browse screen, search within them. To search everything,
   * removing the chip is enough; the reverse (recalling the filter later) is hard
   */
  const openSearch = (): void => {
    const open = shell.searchSeed() !== null;
    shell.openSearch(
      open ? undefined : paletteScopeAt(location.pathname, shell.browseFilter().tags),
    );
    // Drawn now: what is typed next has to land in the field, not wait for it
    flush();
    // Already open with the keys elsewhere: nothing mounts, so nothing would take them back
    document.querySelector<HTMLInputElement>(".search-input")?.focus();
  };

  /** The list of shortcuts. It is the palette's command section, and the palette keeps its home. */
  const openShortcutList = (): void => {
    shell.openPalette(paletteScopeAt(location.pathname, shell.browseFilter().tags));
  };

  /**
   * Scrawl and Browse have no keys of their own. A note's viewer does (e and Enter write), and
   * the window listeners there run in no useful order, so typing does not start a search on it.
   */
  const typingSearches = (): boolean => isActive(ROUTES.SCRAWL) || isActive(ROUTES.BROWSE);

  /** Switching the mode alone would mean "found it, now find it again". */
  const openHit = (hit: SearchHit): void => {
    // The URL points at that one note, or at that day for Scrawl
    if (hit.kind !== "scrawl" && hit.filename) {
      navigate(noteRoute(hit.kind, hit.filename));
    } else {
      navigate(`${ROUTES.SCRAWL}?day=${hit.date}`);
    }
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
    shell.closePalette();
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

  /** On a wide window the list of the surface you are on comes up over the places, not beside. */
  const listCalled = (): boolean => wide() && (isActive(ROUTES.NOTES) || isActive(ROUTES.CODEX));

  const go = (path: RoutePath) => (): void => {
    shell.closePalette();
    // The key of the place you are on: its list is what was asked for, and navigating to the
    // same path would show nothing new
    if (isActive(path) && listCalled()) {
      shell.openSheet("places");
      return;
    }
    navigate(path);
  };

  // The table is also the shortcut list `?` opens (lib/shell-commands.ts)
  const commands = createMemo(() =>
    shellCommands({
      newNote,
      go,
      syncNow: () => {
        shell.closePalette();
        void sync.syncNow();
      },
      // The key of the word at the foot, whose sheet has the list on it
      toggleList: () => {
        shell.closePalette();
        if (shell.sheet() === "places") {
          shell.closeSheet();
        } else {
          shell.openSheet("places");
        }
      },
    }),
  );
  const rows = createMemo(() => commandRows(commands()));

  const runWidgetAction = createWidgetLaunch({
    navigate,
    newNote,
    closePalette: () => shell.closePalette(),
    refreshData: () => shell.refreshData(),
    showToast: (text) => shell.showToast(text),
  });

  // ---- the palm: what a finger does on a phone (lib/palm-gestures.ts) ----

  /** A screen with a level below it: a note over its list, writing over reading. */
  const canGoBack = (): boolean => shell.headerBack() !== null;
  /**
   * A level that is a form being filled in (a template open in its editor), like writing: the
   * keyboard and the form's own bar have the foot, so the word there steps away and the form's
   * own back stands in.
   */
  const editingLevel = (): boolean => writing() || (isActive(ROUTES.TEMPLATES) && canGoBack());
  /**
   * Whether the word at the foot stands. It does on every screen, Settings, Templates and Browse
   * included: it is the way out of them as it is the way in (P8). On a phone not while writing,
   * since the keyboard has the foot then; a wide window has the room to keep it.
   */
  const footShown = (): boolean =>
    !shell.paper() && (wide() || (!editingLevel() && !shell.placesAway() && !shell.quickJot()));
  /**
   * What failed, in words, or nothing. No state is drawn while all is well: saved and synced is
   * what is expected of the app, and the details say when for whoever asks.
   */
  const fault = (): string | undefined =>
    faultWords(shell.saveState().status, sync.status()) || undefined;

  /** One press of the system's back: the topmost layer goes, as a stroke to the right does. */
  const runSystemBack = (historyLeft: boolean, leave: () => void): void => {
    const step = systemBackStep({
      sheetOpen: sheetStanding() || shell.sheet() !== null,
      jotOpen: shell.quickJot(),
      searchOpen: shell.searchSeed() !== null,
      paletteOpen: shell.paletteOpen(),
      paper: shell.paper(),
      level: shell.headerBack() !== null,
      canGoBack: historyLeft,
    });
    switch (step) {
      case "sheet": {
        foldSheet();
        shell.closeSheet();
        break;
      }
      case "jot": {
        shell.setQuickJot(false);
        break;
      }
      case "search": {
        shell.closeSearch();
        break;
      }
      case "palette": {
        shell.closePalette();
        break;
      }
      case "paper": {
        shell.setPaper(false);
        break;
      }
      case "level": {
        shell.headerBack()?.();
        break;
      }
      case "history": {
        globalThis.history.back();
        break;
      }
      default: {
        leave();
      }
    }
  };

  let appRef: HTMLDivElement | undefined;

  onSettled(() => {
    const stops: (() => void)[] = [];
    // So the first record does not wait for a position fix, start measuring now if already permitted
    warmLocation();

    // The Settings screen is lazy-loaded, so the window's shape at startup is decided here
    void applyStartFullscreen();

    stops.push(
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

    // Android's own back peels the same layers as the stroke to the right, not the browser
    // history (lib/system-back.ts). The app module loads on demand: it is Android's alone, and
    // an eager import would carry it into every platform's startup
    if (navigator.userAgent.includes("Android")) {
      stops.push(
        watching(async () => {
          try {
            const { onBackButtonPress, exit } = await import("@tauri-apps/api/app");
            const listener = await onBackButtonPress((press) => {
              runSystemBack(press.canGoBack, () => {
                void exit(0);
              });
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
            sheet: shell.noteState() !== null && canGoBack() && !writing(),
          }),
          back: () => shell.backStage()?.() ?? null,
          sheet: () => shell.noteState()?.toggleSheet(),
          paper: () => shell.setPaper(!shell.paper()),
          // Writing gives way to reading, and the note to the list it came from
          wide: {
            active: wide,
            out: () => {
              if (!listCalled() || shell.sheet()) {
                return null;
              }
              const note = shell.noteState();
              return note?.writing ? note.done : () => shell.openSheet("places");
            },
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

      if (matchesShortcut(e, "search")) {
        e.preventDefault();
        openSearch();
        return;
      }
      for (const command of commands()) {
        if (command.shortcut && matchesShortcut(e, command.shortcut)) {
          e.preventDefault();
          command.run();
          return;
        }
      }
      // The list is the palette's command section itself; not enough content for its own screen.
      // The key has no modifier, so while typing it passes through as a character
      if (e.key === SHORTCUT_LIST_KEY && !shell.paletteOpen() && !isTypingTarget(e.target)) {
        e.preventDefault();
        openShortcutList();
        return;
      }
      if (
        typingSearches() &&
        startsTypedSearch(e) &&
        !shell.paletteOpen() &&
        !shell.searchSeed() &&
        !shell.sheet()
      ) {
        shell.openSearch();
        // Drawn and focused inside the keydown, so this key's own character is the first one in it
        flush();
        return;
      }
      if (e.key === "Escape") {
        if (shell.sheet() !== null) {
          // The topmost layer takes the press: the note under the sheet keeps what it has open
          e.preventDefault();
        }
        shell.closeSheet();
        shell.closePalette();
        // The page alone is left by the same key that leaves everything else
        shell.setPaper(false);
      }
    };
    globalThis.addEventListener("keydown", onKeyDown);

    // Hide the moment the key is released. Leaving the window (Cmd+Tab) sends no keyup, so blur is watched too
    const onKeyUp = (e: KeyboardEvent): void => hints.keyUp(e);
    const onBlur = (): void => hints.hide();
    globalThis.addEventListener("keyup", onKeyUp);
    globalThis.addEventListener("blur", onBlur);
    stops.push(
      () => {
        globalThis.removeEventListener("keydown", onKeyDown);
        globalThis.removeEventListener("keyup", onKeyUp);
        globalThis.removeEventListener("blur", onBlur);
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

  /**
   * The word at the foot, pressed: everywhere else. On a phone's level it is the way out instead,
   * the same as a stroke to the right.
   */
  const pressFoot = (): void => {
    const out = wide() ? null : shell.headerBack();
    if (out) {
      out();
      return;
    }
    shell.openSheet("places");
  };
  /** A place chosen there. The one you are on is open already: what is left of it is its top. */
  const goPlace = (path: RoutePath): void => {
    if (isActive(path)) {
      toTop(appRef?.querySelector(".scrawl-scroll, .list-scroll"));
      return;
    }
    navigate(path);
  };
  /** ⌘ held is the question the keys answer. Whatever is already open has been asked for first. */
  const keysHeld = (): boolean =>
    hints.visible() &&
    !shell.sheet() &&
    !shell.searchSeed() &&
    !shell.paletteOpen() &&
    !shell.quickJot() &&
    !shell.paper() &&
    !standIn();
  const places = createMemo(() =>
    thenClose(
      footPlaces({
        at: location.pathname,
        go: goPlace,
        keys: keysHeld(),
        fault: fault(),
        openFault: () => shell.openSheet("sync"),
      }),
    ),
  );
  /** Beside "close" on the places: what is asked for from anywhere and is not a place. */
  const placeWords = createMemo(() => {
    const key = (name: ShortcutName): string | undefined =>
      keysHeld() ? shortcutLabel(name) : undefined;
    return thenClose([
      { id: "search", label: t().palm.search, aside: key("search"), run: openSearch },
      {
        id: "make",
        label: t().make.word,
        aside: key("newNote"),
        run: () => shell.openSheet("make"),
      },
      {
        id: "settings",
        label: t().header.settings,
        aside: key("settings"),
        run: go(ROUTES.SETTINGS),
      },
    ]);
  });
  const pageKeys = createMemo(() =>
    pageRows({
      note: shell.noteState(),
      list: listCalled() ? () => shell.openSheet("places") : null,
    }),
  );
  /** A list says "make" beside its name: on a phone, and never over an open note. */
  const listing = (): boolean =>
    !wide() && !canGoBack() && (isActive(ROUTES.NOTES) || isActive(ROUTES.CODEX));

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
            {/* The whole of the chrome: one word, the same on every screen. The places, the
                search, the way back and a failure are all behind it */}
            <Show when={footShown()}>
              <FootLine
                word={routeLabel(location.pathname)}
                out={!wide() && canGoBack()}
                fault={fault()}
                onPress={pressFoot}
                slot={shell.setPlacesSlot}
                lift={keyboard()}
                make={make()}
                makeWord={listing() ? { dropAt: shell.dropAt() } : undefined}
              />
            </Show>
            {/* The page alone (85). The way back is the same two fingers, or this one word where
                the foot's stood, for a hand that has only one finger free */}
            <Show when={shell.paper()}>
              <div class="foot-row foot-line foot-line--paper">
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

          <Show when={shell.searchSeed()} keyed>
            {(seed) => (
              <SearchField
                seed={seed}
                commands={rows()}
                lift={keyboard()}
                onOpen={(hit) => {
                  shell.closeSearch();
                  openHit(hit);
                }}
                onClose={() => shell.closeSearch()}
              />
            )}
          </Show>
        </main>
      </div>

      <SyncProgressLine progress={sync.progress()} />

      {/* Whatever the foot is asked rises from it on the one sheet, whoever asked */}
      <Switch>
        <Match when={shell.sheet() === "places"}>
          <FootSheet
            label={t().library.places}
            lift={keyboard()}
            words={placeWords()}
            over={listCalled() ? <ListPlace /> : undefined}
            onClose={shell.closeSheet}
          >
            <PickRows rows={places()} />
          </FootSheet>
        </Match>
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
        {/* While ⌘ is held: the same sheet with every key on it, what the page itself can be
            asked first. It is read, so nothing takes the keys or the pointer from the page */}
        <Match when={keysHeld()}>
          <FootSheet
            label={t().library.places}
            glance
            words={placeWords()}
            onClose={shell.closeSheet}
          >
            <PickRows rows={pageKeys()} />
            <PickRows rows={places()} />
          </FootSheet>
        </Match>
      </Switch>

      <UndoToast />

      {/* The harness's stand-in for the window the OS key floats over other apps */}
      <Show when={standIn()}>
        <CaptureStandIn onClose={() => setStandIn(false)} />
      </Show>

      <FirstRunCard
        when={sync.status() === "needs-setup"}
        onFirstDevice={() => navigate(settingsPage("sync"))}
      />

      <Show when={shell.paletteOpen()}>
        <CommandPalette
          scopeTags={shell.paletteScope()?.tags ?? []}
          commands={rows()}
          onSelectHit={(hit) => {
            shell.closePalette();
            openHit(hit);
          }}
          onClose={() => shell.closePalette()}
        />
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
