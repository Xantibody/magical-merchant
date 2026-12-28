/**
 * The ways into Scrawl from outside the app, said where they can be looked up and tried: the OS
 * key's window (38, 67), the link a Spotlight Shortcut opens (78), and on Android the icon's held
 * shortcuts and Share. Every one of them has a visible way to try it here, so none is a key or a
 * gesture only someone told about would find.
 */

import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "../../components/FootSheet";
import PickRows from "../../components/PickRows";
import {
  captureKeyLabel,
  deliverMockLink,
  isBrowserMock,
  scrawlLink,
  setStandIn,
  SHORTCUT_URL,
} from "../../lib/capture-window";
import { typedInvoke } from "../../lib/commands";
import { t } from "../../lib/i18n";
import type { PickRow } from "../../lib/pick";

/** A desktop: a pointer that hovers. A phone has the held word, the icon and Share instead */
function desktop(): boolean {
  return globalThis.matchMedia("(hover: hover)").matches;
}

/** The window the key floats: the real one in the app, the page's stand-in in the harness. */
async function tryWindow(): Promise<void> {
  if (isBrowserMock()) {
    setStandIn(true);
    return;
  }
  try {
    await typedInvoke("capture_window_show");
  } catch {
    // An older shell without the window: the key's row still says what it would do
  }
}

export default function OutsideSheet(props: {
  say: (text: string) => void;
  onClose: () => void;
}): JSX.Element {
  const copyLink = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(SHORTCUT_URL);
      props.say(t().reach.linkCopied);
    } catch {
      props.say(t().common.copyFailed);
    }
  };

  const windowRow = (): PickRow => ({
    id: "window",
    label: t().reach.outsideKey,
    aside: captureKeyLabel(),
    run: () => {
      props.onClose();
      void tryWindow();
    },
  });
  const linkRows = (): PickRow[] => [
    {
      id: "link",
      label: t().reach.copyLink,
      run: () => {
        void copyLink();
      },
    },
    // Only the harness can play Spotlight; in the app the link is tried from there
    ...(isBrowserMock()
      ? [
          {
            id: "try-link",
            label: t().reach.tryLink,
            run: () => {
              props.onClose();
              deliverMockLink(scrawlLink(t().reach.tryLinkText));
            },
          },
        ]
      : []),
  ];

  return (
    <FootSheet label={t().reach.outsideTitle} onClose={() => props.onClose()}>
      <Show
        when={desktop()}
        fallback={
          <>
            <p class="sheet-line">{t().reach.phoneOnly}</p>
            <p class="sheet-line">{t().reach.phoneOnlySub}</p>
          </>
        }
      >
        <PickRows rows={[windowRow()]} />
        <p class="sheet-line">{t().reach.outsideKeySub}</p>
        <PickRows rows={linkRows()} />
        <p class="sheet-line">{t().reach.outsideLinkSub}</p>
      </Show>
    </FootSheet>
  );
}
