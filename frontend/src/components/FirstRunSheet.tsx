import { createSignal, onSettled, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import PickRows from "./PickRows";
import SheetField from "./SheetField";
import { typedInvoke } from "../lib/commands";
import { t } from "../lib/i18n";
import { syncErrorText } from "../lib/sync-status";

const SEEN_KEY = "first-run-dismissed";

/** Whether this device still has to be told that the sync is there to be set up. */
export function firstRunUnseen(): boolean {
  return localStorage.getItem(SEEN_KEY) !== "1";
}

interface FirstRunSheetProps {
  lift?: number;
  /** Goes to where the first device is set up: it has no code to paste yet. */
  onFirstDevice: () => void;
  onClose: () => void;
}

/**
 * The sync guide, shown once on the first launch.
 *
 * Sync is not required. Unless it says first that the app keeps working without being
 * set up, it reads as "it cannot be used unless it is set up".
 */
export default function FirstRunSheet(props: FirstRunSheetProps): JSX.Element {
  const [code, setCode] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [failure, setFailure] = createSignal("");

  // Whichever way it goes, it was seen. An app killed under it shows it again
  onSettled(() => () => localStorage.setItem(SEEN_KEY, "1"));

  const connect = (): void => {
    if (!code().trim() || saving()) {
      return;
    }
    setSaving(true);
    setFailure("");
    void (async () => {
      try {
        await typedInvoke("connect_sync_with_code", { code: code() });
        props.onClose();
      } catch (error) {
        setFailure(syncErrorText(error));
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <FootSheet
      label={t().firstRun.title}
      lift={props.lift}
      words={
        code().trim()
          ? [{ id: "connect", label: t().settings.connect, disabled: saving(), run: connect }]
          : []
      }
      onClose={() => props.onClose()}
    >
      <p class="sheet-line">{t().firstRun.body}</p>
      <p class="sheet-line">{t().firstRun.hint}</p>
      <SheetField
        secret
        label={t().settings.connectionCode}
        value={code()}
        placeholder="mm1-…"
        onInput={setCode}
        onEnter={connect}
      />
      <Show when={failure()}>
        {(why) => (
          <p class="sheet-line" data-tone="danger" role="alert">
            {why()}
          </p>
        )}
      </Show>
      <PickRows
        rows={[{ id: "first", label: t().firstRun.firstDevice, run: () => props.onFirstDevice() }]}
      />
    </FootSheet>
  );
}
