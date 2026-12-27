import { createEffect, createMemo, flush, onCleanup, onSettled, Show } from "solid-js";
import { Portal } from "@solidjs/web";
import type { JSX } from "@solidjs/web";
import { useLocation, useNavigate } from "@solidjs/router";
import Icon from "../components/Icon";
import CommandPalette from "../components/CommandPalette";
import Popover from "../components/Popover";
import SearchField from "../components/SearchField";
import KeyPanel from "../components/KeyPanel";
import QuickJot from "../components/QuickJot";
import CaptureStandIn from "../components/CaptureStandIn";
import {
  isBrowserMock,
  isCaptureKey,
  setStandIn,
  standIn,
  watchCaptured,
} from "../lib/capture-window";
import SheetGrip from "../components/SheetGrip";
import { StatusDetails, StatusLinks } from "../components/StatusDetails";
import SyncPopover from "../components/SyncPopover";
import SyncProgressLine from "../components/SyncProgressLine";
import UndoToast from "../components/UndoToast";
import FirstRunCard from "../components/FirstRunCard";
import FootLine from "../components/FootLine";
import { foldRing, ringStanding } from "../components/Ring";
import { createKeyboardInset } from "../lib/keyboard-inset";
import { ShellProvider, useShell } from "../lib/shell";
import { watchLeave } from "../lib/leave";
import { watchReturn } from "../lib/return";
import { createSyncState, syncAlertText } from "../lib/sync";
import { applyTheme, theme } from "../lib/theme";
import { t } from "../lib/i18n";
import { createHints } from "../lib/hints";
import {
  isTypingTarget,
  matchesShortcut,
  SHORTCUT_LIST_KEY,
  startsTypedSearch,
} from "../lib/shortcuts";
import { ROUTES, routeLabel, settingsPage } from "../lib/routes";
import { footPlaces } from "../lib/foot-places";
import { pageRows, placeRows } from "../lib/key-rows";
import { faultWords, stateWords } from "../lib/state-words";
import type { KeyRow } from "../lib/key-rows";
import { ringChoices } from "../lib/ring";
import { toTop } from "../lib/scrawl-scroll";
import type { RoutePath } from "../lib/routes";
import { noteRoute, writeRoute } from "../lib/note-route";
import { typedInvoke } from "../lib/commands";
import type { NoteKind, SearchHit } from "../lib/commands";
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

/** Scrawl's own field, under the thumb on a phone and at the sheet's foot on a wide window. */
function focusScrawlField(): void {
  requestAnimationFrame(() =>
    document
      .querySelector<HTMLTextAreaElement>(".scrawl .capture-input, .scrawl-dock .capture-input")
      ?.focus(),
  );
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
   * one-line window, and the search field, which lies at the foot too (reach.css).
   */
  const keyboard = createKeyboardInset(
    () => !wide() && (isActive(ROUTES.SCRAWL) || shell.quickJot() || shell.searchSeed() !== null),
  );

  createEffect(
    () => location.pathname,
    () => {
      shell.setQuickJot(false);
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

  const closeAnd = (run: () => void) => (): void => {
    shell.closePopovers();
    hints.hide();
    run();
  };
  /** The state's details, called by a row that goes away as it is pressed. */
  const openStatus = (): void => {
    shell.closePopovers();
    requestAnimationFrame(() => shell.togglePopover("sync"));
  };

  const newNote = (): void => {
    shell.closePalette();
    void (async () => {
      let path;
      try {
        path = await typedInvoke("create_draft", {
          body: "",
          tags: [],
          client: await getDeviceSignals(),
        });
      } catch {
        shell.showToast(t().notes.createFailed);
        return;
      }
      shell.refreshData();
      navigate(writeRoute("note", path.split("/").at(-1)));
    })();
  };

  /** An empty record of `kind`, opened to write: a petal of the ring, from wherever it bloomed. */
  const newOf = (kind: NoteKind): void => {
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

  /**
   * The template sheet: it hangs from a list's own "new", so from anywhere else the Note list is
   * where it opens. Arriving there mounts the list first, and the sheet opens over it.
   */
  const openTemplates = (): void => {
    if (!isActive(ROUTES.NOTES) && !isActive(ROUTES.CODEX)) {
      navigate(ROUTES.NOTES);
    }
    shell.closePopovers();
    requestAnimationFrame(() => shell.togglePopover("new-note-menu"));
  };

  /** Scrawl's calendar: it belongs to that page, so from anywhere else the page comes first. */
  const openCalendar = (): void => {
    if (!isActive(ROUTES.SCRAWL)) {
      navigate(ROUTES.SCRAWL);
    }
    shell.closePopovers();
    requestAnimationFrame(() => shell.togglePopover("calendar"));
  };

  // The petals of the word at the foot, held (lib/ring.ts keeps their one order). On Scrawl the
  // line is the field right there
  const ring = createMemo(() => {
    const onScrawl = isActive(ROUTES.SCRAWL);
    return ringChoices({
      onScrawl,
      jot: () => (onScrawl ? focusScrawlField() : shell.setQuickJot(true)),
      note: () => newOf("note"),
      codex: () => newOf("codex"),
      template: openTemplates,
    });
  });

  const go = (path: RoutePath) => (): void => {
    shell.closePalette();
    // The place you are on, pressed again with its list tucked under the note: the list is
    // what was asked for, and navigating to the same path would show nothing new
    const sheet = shell.pageLevels()?.beside;
    if (location.pathname === path && sheet?.tucked()) {
      sheet.tuck(false);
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
      // The grip's key: the sheet beside the page (a note's list). Without one it does nothing
      toggleSidebar: () => {
        shell.closePalette();
        const sheet = shell.pageLevels()?.beside;
        sheet?.tuck(!sheet.tucked());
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
      ringOpen: ringStanding(),
      jotOpen: shell.quickJot(),
      searchOpen: shell.searchSeed() !== null,
      paletteOpen: shell.paletteOpen(),
      paper: shell.paper(),
      level: shell.headerBack() !== null,
      canGoBack: historyLeft,
    });
    switch (step) {
      case "ring": {
        foldRing();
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
          sheet: () => shell.noteState()?.openSettings(),
          paper: () => shell.setPaper(!shell.paper()),
          // The page's own levels (writing, the list)
          wide: {
            active: wide,
            out: () => shell.pageLevels()?.out() ?? null,
            cover: () => shell.pageLevels()?.cover() ?? null,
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
        !shell.popover()
      ) {
        shell.openSearch();
        // Drawn and focused inside the keydown, so this key's own character is the first one in it
        flush();
        return;
      }
      if (e.key === "Escape") {
        shell.closePopovers();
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

  /** The sheet beside a wide window's page (a note's list), which the page's grip moves. */
  const beside = () => shell.pageLevels()?.beside ?? null;
  /**
   * The word at the foot, pressed: the list of everywhere else. On a phone's level it is the way
   * out instead, the same as a stroke to the right.
   */
  const pressFoot = (word: HTMLElement): void => {
    if (wide()) {
      shell.togglePopover("places", word);
      return;
    }
    const out = shell.headerBack();
    if (out) {
      out();
      return;
    }
    shell.openSearch({ places: true });
  };
  /** A place chosen there. The one you are on is open already: what is left of it is its top. */
  const goPlace = (path: RoutePath): void => {
    if (isActive(path) && !canGoBack()) {
      toTop(appRef?.querySelector(".scrawl-scroll, .list-scroll"));
      return;
    }
    go(path)();
  };
  const places = createMemo(() =>
    footPlaces({
      at: location.pathname,
      go: goPlace,
      toDate: openCalendar,
      fault: fault(),
      openFault: openStatus,
    }),
  );
  /** A board's rows: whatever is pressed, the board has done its work and goes. */
  const thenClose = (groups: KeyRow[][]): KeyRow[][] =>
    groups.map((group) => group.map((row) => ({ ...row, run: closeAnd(row.run) })));
  const placeBoard = createMemo(() =>
    thenClose(
      placeRows({
        at: location.pathname,
        go,
        search: openSearch,
        newNote,
        state: {
          words: stateWords(shell.saveState(), sync.status()),
          failed: fault() !== undefined,
        },
        openState: openStatus,
      }),
    ),
  );
  const pageBoard = createMemo(() => {
    const list = beside();
    return thenClose(
      pageRows({
        note: shell.noteState(),
        list: list && { tucked: list.tucked(), toggle: () => list.tuck(!list.tucked()) },
      }),
    );
  });
  /** ⌘ held is the question the boards answer. Whatever is already open has been asked for first. */
  const boardsHeld = (): boolean =>
    hints.visible() &&
    !shell.popover() &&
    !shell.searchSeed() &&
    !shell.paletteOpen() &&
    !shell.quickJot() &&
    !shell.paper() &&
    !standIn();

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
        {/* A note's page lies on its list, and the grip at the note's own edge (Workspace hands
            it over) tucks that list under the page; the wrapper adds no box of its own there.
            A page with no list beside it has no grip: there is nothing for one to move */}
        <Show when={wide()}>
          <Show when={beside()}>
            {(sheet) => (
              <Portal mount={sheet().edge}>
                <SheetGrip
                  open={!sheet().tucked()}
                  label={sheet().tucked() ? t().palm.listOut : t().palm.listTuck}
                  onToggle={() => sheet().tuck(!sheet().tucked())}
                  onCover={() => sheet().tuck(true)}
                  onOut={() => sheet().tuck(false)}
                />
              </Portal>
            )}
          </Show>
        </Show>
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
                open={wide() ? shell.popover() === "places" : undefined}
                onPress={pressFoot}
                slot={shell.setPlacesSlot}
                lift={keyboard()}
                choices={ring()}
              />
            </Show>
          </div>

          <Show when={shell.quickJot() && !wide()}>
            <QuickJot lift={keyboard()} onClose={() => shell.setQuickJot(false)} />
          </Show>

          <Show when={shell.searchSeed()} keyed>
            {(seed) => (
              <SearchField
                seed={seed}
                commands={rows()}
                places={places()}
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

      {/* The page alone (85). The way back is the same two fingers, or this one quiet button
          for a hand that has only one free */}
      <Show when={shell.paper()}>
        <button
          type="button"
          class="paper-back"
          title={t().palm.paperHint}
          onClick={() => shell.setPaper(false)}
        >
          <Icon name="x" size={14} />
          {t().palm.paperBack}
        </button>
      </Show>

      <SyncProgressLine progress={sync.progress()} />

      {/* A wide window's list of everywhere else, over the word that was pressed for it */}
      <Popover
        open={shell.popover() === "places"}
        onClose={() => shell.closePopovers()}
        trigger={shell.popoverTrigger}
        label={t().library.places}
        class="popover-anchor popover-anchor--places"
      >
        <KeyPanel groups={placeBoard()} />
      </Popover>

      {/* One status container hangs off the window, whatever opened it */}
      <Popover
        open={shell.popover() === "sync"}
        onClose={() => shell.closePopovers()}
        trigger={shell.popoverTrigger}
        label={t().header.sync}
        class="popover-anchor popover-anchor--sync"
      >
        <SyncPopover
          sync={sync}
          onClose={() => shell.closePopovers()}
          foot={
            <StatusLinks
              onScrawl={closeAnd(go(ROUTES.SCRAWL))}
              onSearch={closeAnd(openSearch)}
              onSettings={closeAnd(go(ROUTES.SETTINGS))}
              onKeys={openShortcutList}
            />
          }
        >
          <StatusDetails onClose={() => shell.closePopovers()} />
        </SyncPopover>
      </Popover>

      {/* Both boards while ⌘ is held: everywhere else over the foot, and what the page itself
          can be asked at its corner. They are read, so nothing takes the keys from the page */}
      <Show when={boardsHeld()}>
        <section class="popover-anchor popover-anchor--places" aria-label={t().library.places}>
          <KeyPanel groups={placeBoard()} />
        </section>
        <Show when={pageBoard().length > 0}>
          <section class="popover-anchor popover-anchor--page" aria-label={t().library.page}>
            <KeyPanel groups={pageBoard()} />
          </section>
        </Show>
      </Show>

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

      {/* A wide window's one-line window floats at the page's foot, centred (68's pointer way) */}
      <Show when={shell.quickJot() && wide()}>
        <QuickJot wide onClose={() => shell.setQuickJot(false)} />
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
