import { createMemo } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import MindmapView from "./MindmapView";
import { typedInvoke } from "../lib/commands";
import { t } from "../lib/i18n";
import { mapNotes } from "../lib/map-cards";
import { noteToTree } from "../lib/mindmap";
import type { MindmapNode } from "../lib/mindmap";
import { noteRoute } from "../lib/note-route";
import type { FoundNote } from "../lib/search-hits";

interface TagMapProps {
  notes: FoundNote[];
  /** What gathered them. Its picture is named after them. */
  tags: string[];
  /** The first card of a note was pressed. */
  onOpen: (route: string) => void;
  onClose: () => void;
  onError: (message: string) => void;
}

/** One that cannot be read has `unread` on its card, and the others are still on the map. */
async function readTree({ filename, title }: FoundNote, unread: string): Promise<MindmapNode> {
  try {
    const { body } = await typedInvoke("read_note", { filename });
    return noteToTree(title, body);
  } catch {
    return noteToTree(title, `- ${unread}`);
  }
}

/**
 * The Notes and Codexes that a tag gathers on one map, a tree each, as high and as wide as the
 * window. It is read, arranged and saved as a picture here; what leaves it is a press on a note.
 */
export default function TagMap(props: TagMapProps): JSX.Element {
  const trees = createMemo(
    () => {
      const { unread } = t().search;
      return Promise.all(
        props.notes.map(async (note) => ({
          route: noteRoute(note.kind, note.filename),
          title: note.title,
          tree: await readTree(note, unread),
        })),
      );
    },
    { loadingValue: [] },
  );
  let save: (() => void) | undefined;
  return (
    <FootSheet
      full
      label={t().notes.map}
      onClose={() => props.onClose()}
      words={[{ id: "save-map", label: t().notes.saveMap, run: () => save?.() }]}
      over={
        <MindmapView
          roots={mapNotes(trees())}
          onOpen={(route) => props.onOpen(route)}
          exportStem={props.tags.join("-")}
          onReady={(saves) => {
            save = saves;
          }}
          onError={(message) => props.onError(message)}
        />
      }
    />
  );
}
