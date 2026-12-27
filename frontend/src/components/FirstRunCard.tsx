import { createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import { typedInvoke } from "../lib/commands";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/ime";
import { syncErrorText } from "../lib/sync-status";

const DISMISSED_KEY = "first-run-dismissed";

interface FirstRunCardProps {
  /** Shown only when sync is unconfigured. Once set up there is no point, even on first run. */
  when: boolean;
  /** Goes to where the first device is set up: it has no code to paste yet. */
  onFirstDevice: () => void;
}

/**
 * The sync guide, shown once on the first launch.
 *
 * Sync is not required. Unless it says first that the app keeps working without being
 * set up, it reads as "it cannot be used unless it is set up".
 */
export default function FirstRunCard(props: FirstRunCardProps): JSX.Element {
  const [dismissed, setDismissed] = createSignal(localStorage.getItem(DISMISSED_KEY) === "1");
  const [code, setCode] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [failure, setFailure] = createSignal("");

  const close = (): void => {
    localStorage.setItem(DISMISSED_KEY, "1");
    setDismissed(true);
  };

  const connect = (): void => {
    if (!code().trim() || saving()) {
      return;
    }
    setSaving(true);
    setFailure("");
    void (async () => {
      try {
        await typedInvoke("connect_sync_with_code", { code: code() });
        close();
      } catch (error) {
        setFailure(syncErrorText(error));
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <Show when={props.when && !dismissed()}>
      <div class="first-run-overlay">
        <div class="first-run" role="dialog" aria-modal="true" aria-labelledby="first-run-title">
          <Icon name="cloud-check" size={24} />
          <h2 id="first-run-title" class="first-run-title">
            {t().firstRun.title}
          </h2>
          <p class="first-run-body">
            {t().firstRun.body}
            <br />
            {t().firstRun.hint}
          </p>

          <input
            type="password"
            class="first-run-input"
            aria-label={t().settings.connectionCode}
            value={code()}
            placeholder="mm1-…"
            autocomplete="off"
            onInput={(e) => setCode(e.currentTarget.value)}
            onKeyDown={(e) => {
              // The Enter that confirms a conversion belongs to the IME. It does not connect (#102)
              if (e.key === "Enter" && !isImeComposing(e)) {
                e.preventDefault();
                connect();
              }
            }}
          />
          <Show when={failure()}>
            <p class="first-run-error">{failure()}</p>
          </Show>

          <div class="first-run-actions">
            <button
              type="button"
              class="button-primary"
              disabled={!code().trim() || saving()}
              onClick={connect}
            >
              {t().firstRun.connect}
            </button>
            <button
              type="button"
              class="button-secondary"
              onClick={() => {
                close();
                props.onFirstDevice();
              }}
            >
              {t().firstRun.firstDevice}
            </button>
            <button type="button" class="button-secondary" onClick={close}>
              {t().firstRun.later}
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
