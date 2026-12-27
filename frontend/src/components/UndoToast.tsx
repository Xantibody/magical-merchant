import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { t } from "../lib/i18n";
import { useShell } from "../lib/shell";

export default function UndoToast(): JSX.Element {
  const shell = useShell();

  return (
    <Show when={shell.toast()}>
      {(toast) => (
        <div class="undo-toast" role="status">
          <span>{toast().message}</span>
          <Show when={toast().detail}>
            {(detail) => <span class="undo-toast-detail">{detail()}</span>}
          </Show>
          <Show when={toast().undo}>
            {(undo) => (
              <button
                type="button"
                class="undo-toast-action"
                onClick={() => {
                  const putBack = undo();
                  shell.dismissToast();
                  putBack();
                }}
              >
                {t().common.undo}
              </button>
            )}
          </Show>
        </div>
      )}
    </Show>
  );
}
