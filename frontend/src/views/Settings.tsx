import { createEffect, createMemo, createSignal, Match, Show, Switch } from "solid-js";
import type { JSX } from "@solidjs/web";
import { useNavigate, useSearchParams } from "@solidjs/router";
import { getVersion } from "@tauri-apps/api/app";
import Choices from "../components/Choices";
import FootSheet from "../components/FootSheet";
import PickRows from "../components/PickRows";
import { createAside } from "../lib/aside";
import { enterFullscreen, readStartFullscreen, writeStartFullscreen } from "../lib/fullscreen";
import { applyLocale, readStoredLocale, t } from "../lib/i18n";
import type { LocalePreference } from "../lib/i18n";
import { createKeyboardInset } from "../lib/keyboard-inset";
import { createWide } from "../lib/media";
import type { PickRow } from "../lib/pick";
import { isMacDesktop } from "../lib/platform";
import { CONNECTION_ASKED, ROUTES } from "../lib/routes";
import { useShell } from "../lib/shell";
import { chooseTheme, theme, THEMES } from "../lib/theme";
import ConnectionSheet, { createConnection } from "./settings/ConnectionSheet";
import GlyphSheet, { createGlyphState } from "./settings/GlyphSheet";
import OutsideSheet from "./settings/OutsideSheet";
import "../styles/settings.css";

/** The language as it is written in itself, so it can be found from one nobody here can read. */
function languages(): readonly (readonly [LocalePreference, string])[] {
  return [
    ["system", t().settings.languageSystem],
    ["ja", t().settings.languageJa],
    ["en", t().settings.languageEn],
  ];
}

/**
 * What can be set, one word to a line, and what it is set to right after it. The words are all
 * there is on the page: a press on one raises what it is about from the foot, as everywhere else.
 */
export default function Settings(): JSX.Element {
  const shell = useShell();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const wide = createWide();
  const keyboard = createKeyboardInset(
    () => !wide() && (shell.sheet() === "glyphs" || shell.sheet() === "connection"),
  );

  // The sync's own sheet and the first run's lead here for the bucket. The word is taken out of
  // the URL once it is answered, so the same link asks again. The shell folds what was up when the
  // place changes, which is this same moment, so what is asked for comes up right after it
  createEffect(
    () => searchParams.ask === CONNECTION_ASKED,
    (asked) => {
      if (asked) {
        setSearchParams({ ask: undefined }, { replace: true });
        queueMicrotask(() => shell.openSheet("connection"));
      }
    },
  );

  /**
   * The version from tauri.conf.json as is. It matches the release tag, so it tells which build is
   * on the device. If it cannot be read, the line is not there: Settings failing to open is worse
   * than the version not showing
   */
  const version = createAside(() => getVersion());
  const connection = createConnection((text) => shell.showToast(text));
  const glyphs = createGlyphState((text, undo) => shell.showToast(text, undo));

  const [language, setLanguage] = createSignal<LocalePreference>(readStoredLocale());
  const chooseLanguage = (preference: LocalePreference): void => {
    setLanguage(preference);
    applyLocale(preference);
  };

  const [startFullscreen, setStartFullscreen] = createSignal(readStartFullscreen());
  const toggleStartFullscreen = (): void => {
    const on = !startFullscreen();
    setStartFullscreen(on);
    writeStartFullscreen(on);
    // Turning it on goes fullscreen right now instead of waiting for next launch. Turning it off
    // touches nothing: a setting has no reason to leave the fullscreen in use right now
    if (on) {
      void enterFullscreen();
    }
  };

  const rows = createMemo((): PickRow[] => [
    {
      id: "language",
      label: t().settings.language,
      aside: languages().find(([id]) => id === language())?.[1],
      run: () => shell.openSheet("language"),
    },
    // The one place the theme is chosen. Something touched a few times a year does not belong
    // where it is seen every time
    {
      id: "theme",
      label: t().settings.theme,
      aside: t().theme[theme()],
      run: () => shell.openSheet("theme"),
    },
    // Only macOS has a window that can go fullscreen. On Android a press would do nothing
    ...(isMacDesktop()
      ? [
          {
            id: "fullscreen",
            label: t().settings.startFullscreen,
            on: startFullscreen(),
            run: toggleStartFullscreen,
          },
        ]
      : []),
    { id: "templates", label: t().templates.title, run: () => navigate(ROUTES.TEMPLATES) },
    { id: "glyphs", label: t().settings.glyphs, run: () => shell.openSheet("glyphs") },
    { id: "outside", label: t().reach.outsideTitle, run: () => shell.openSheet("outside") },
    {
      id: "sync",
      label: t().header.sync,
      aside: connection.connected() ? t().common.on : undefined,
      // Without a bucket the sync has nothing to say but that, so the way to one comes first
      run: () => shell.openSheet(connection.connected() ? "sync" : "connection"),
    },
  ]);

  return (
    <div class="settings">
      <section class="settings-column" aria-label={t().settings.title}>
        <PickRows rows={rows()} />
        <Show when={version()}>
          {(built) => <p class="sheet-line">{t().settings.versionLine(built())}</p>}
        </Show>
      </section>

      <Switch>
        <Match when={shell.sheet() === "language"}>
          <FootSheet label={t().settings.language} onClose={shell.closeSheet}>
            <Choices
              label={t().settings.language}
              choices={languages().map(([id, label]) => ({
                id,
                label,
                on: language() === id,
                run: () => chooseLanguage(id),
              }))}
            />
          </FootSheet>
        </Match>
        <Match when={shell.sheet() === "theme"}>
          <FootSheet label={t().settings.theme} onClose={shell.closeSheet}>
            <Choices
              label={t().settings.theme}
              choices={THEMES.map((id) => ({
                id,
                label: t().theme[id],
                on: theme() === id,
                run: () => chooseTheme(id),
              }))}
            />
          </FootSheet>
        </Match>
        <Match when={shell.sheet() === "glyphs"}>
          <GlyphSheet glyphs={glyphs} lift={keyboard()} onClose={shell.closeSheet} />
        </Match>
        <Match when={shell.sheet() === "outside"}>
          <OutsideSheet say={(text) => shell.showToast(text)} onClose={shell.closeSheet} />
        </Match>
        <Match when={shell.sheet() === "connection"}>
          <ConnectionSheet connection={connection} lift={keyboard()} onClose={shell.closeSheet} />
        </Match>
      </Switch>
    </div>
  );
}
