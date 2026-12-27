import { Errored, Loading } from "solid-js";
import type { JSX } from "@solidjs/web";
import { errorText } from "../lib/commands";
import { t } from "../lib/i18n";

/**
 * Where a page is drawn. One that cannot be says why in its own place, and what stands around it
 * goes on: an error nobody catches stops every update of the app, the way to another page included.
 */
export default function PageBoundary(props: { children?: JSX.Element }): JSX.Element {
  return (
    <Errored
      fallback={(error, reset) => (
        <div class="page-error" role="alert">
          <p class="page-error-title">{t().common.pageFailed}</p>
          <p class="page-error-reason">{errorText(error())}</p>
          <button type="button" class="page-error-retry" onClick={reset}>
            {t().common.retry}
          </button>
        </div>
      )}
    >
      {/* The chrome is up while the first page's chunk loads. A move from one page to another
          keeps the old one until the new one is there */}
      <Loading>{props.children}</Loading>
    </Errored>
  );
}
