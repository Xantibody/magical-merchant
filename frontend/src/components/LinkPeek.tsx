import { createMemo } from "solid-js";
import type { JSX } from "@solidjs/web";
import NotePeek from "./NotePeek";
import { typedInvoke } from "../lib/commands";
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

  return (
    <NotePeek
      title={note()?.title || props.title || ""}
      source={note()?.body ?? ""}
      missing={note() === null ? t().palm.peekMissing : undefined}
      noteTitles={props.noteTitles}
      words={[{ id: "open", label: t().palm.peekOpen, run: () => props.onOpen() }]}
      onClose={() => props.onClose()}
    />
  );
}
