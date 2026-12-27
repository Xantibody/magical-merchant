import { createMemo, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import CaptureBar from "./CaptureBar";
import { typedInvoke } from "../lib/commands";
import { MODE_LABELS, ROUTES } from "../lib/routes";
import type { TagCount } from "../lib/tags";

interface CaptureLineProps {
  /** Records the line; a refusal is left to throw, and the line keeps what was typed. */
  onSend: (text: string) => Promise<void>;
  /** ⌘Enter, or send slid up: the line becomes a Note's title. */
  onPromote: (text: string) => Promise<void>;
  /** Esc: the line goes and the draft stays for the next time. */
  onClose: () => void;
  onError: () => void;
  /** The `/` menu's rows; where there is no app around the line they simply close it. */
  onSearch?: () => void;
  onNewNote?: () => void;
}

/**
 * Scrawl's own line at the foot (its word, then its field) for wherever Scrawl is not on screen:
 * over the app's own page (`QuickJot`), over another app (the OS key, 38 / 67), and as the
 * harness's stand-in for that window. The draft is the field's own (CaptureBar keeps it on the
 * device), so a line begun in one finishes in any.
 */
export default function CaptureLine(props: CaptureLineProps): JSX.Element {
  let line: HTMLDivElement | undefined;
  // The tags used anywhere, most used first, for the field's completion
  const known = createMemo<TagCount[]>(
    async () => {
      try {
        const used = await typedInvoke("count_tags");
        return used.map((usage) => ({ tag: usage.tag, count: usage.notes + usage.entries }));
      } catch {
        return [];
      }
    },
    { loadingValue: [] },
  );

  // It was asked for to be written in, so the field has the focus the moment it appears
  onSettled(() => {
    line?.querySelector<HTMLTextAreaElement>(".capture-input")?.focus();
  });

  return (
    <div
      class="capture-line"
      ref={line}
      role="presentation"
      onKeyDown={(e) => {
        // The field's own Esc folds a completion first and marks the key as handled
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.stopPropagation();
          props.onClose();
        }
      }}
    >
      <span class="foot-word foot-word--first foot-place">{MODE_LABELS[ROUTES.SCRAWL]}</span>
      <CaptureBar
        knownTags={known()}
        onSend={props.onSend}
        onPromote={props.onPromote}
        onError={props.onError}
        onSearch={() => (props.onSearch ?? props.onClose)()}
        onNewNote={() => (props.onNewNote ?? props.onClose)()}
      />
    </div>
  );
}
