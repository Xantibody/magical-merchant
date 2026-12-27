import { createMemo, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import MarkdownPreview from "./MarkdownPreview";
import { typedInvoke } from "../lib/commands";
import { glyphs } from "../lib/glyphs";
import { t } from "../lib/i18n";
import { splitTitle } from "../lib/note-title";

interface LinkPeekProps {
  filename: string;
  /** The title the list knows; the note's own heading takes over once it is read. */
  title?: string;
  noteTitles: ReadonlyMap<string, string>;
  /** Open it for real, in place of the note being read. */
  onOpen: () => void;
  onClose: () => void;
}

/**
 * A `[[link]]`'s note raised over the one being read (88), so following a reference does not
 * lose the place: read it and put it away, or open it for real.
 *
 * Read-only and read once: nothing here writes, so it needs no revision of its own.
 */
export default function LinkPeek(props: LinkPeekProps): JSX.Element {
  // Undefined until it is read, null when there is no such note
  const note = createMemo<ReturnType<typeof splitTitle> | null | undefined>(
    async () => {
      try {
        const read = await typedInvoke("read_note", { filename: props.filename });
        return splitTitle(read.body);
      } catch {
        return null;
      }
    },
    { loadingValue: undefined },
  );

  const title = (): string => note()?.title || props.title || t().notes.untitled;

  return (
    <FootSheet
      label={title()}
      full
      words={[{ id: "open", label: t().palm.peekOpen, run: () => props.onOpen() }]}
      onClose={() => props.onClose()}
    >
      <article class="link-peek">
        <h2 class="link-peek-title">{title()}</h2>
        <Show when={note() !== null} fallback={<p class="sheet-line">{t().palm.peekMissing}</p>}>
          <MarkdownPreview
            source={note()?.body ?? ""}
            noteTitles={props.noteTitles}
            glyphs={glyphs()}
          />
        </Show>
      </article>
    </FootSheet>
  );
}
