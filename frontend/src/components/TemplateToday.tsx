import { createMemo } from "solid-js";
import type { JSX } from "@solidjs/web";
import NotePeek from "./NotePeek";
import type { Note } from "../lib/commands";
import { locale } from "../lib/i18n";
import { toNoteItems } from "../lib/items";
import { splitTitle } from "../lib/note-title";
import { resolveBody, resolveLine } from "../lib/template-vars";

interface TemplateTodayProps {
  /** The template as it stands on the page, saved or not, its title line included. */
  source: string;
  tags: string[];
  /** Its saved name, as the notes made from it carry it. A new template has none. */
  name: string | undefined;
  /** The notes on disk, to find the one `{{prev}}` would link to. */
  notes: readonly Note[];
  onClose: () => void;
}

const stem = (filename: string): string => filename.replace(/\.md$/u, "");

/**
 * The note a template would make now, raised over the template: what it says today, which example
 * is left out, where "previous" leads. A misspelled variable stands there as it was written.
 */
export default function TemplateToday(props: TemplateTodayProps): JSX.Element {
  const made = createMemo<{ title: string; body: string; tags: string[] }>(() => {
    const now = new Date();
    const { name } = props;
    // The filename is the creation time, so the last by name is the latest, as in core
    const last = props.notes
      .filter((note) => name !== undefined && note.template === name)
      .map((note) => stem(note.filename))
      .toSorted()
      .at(-1);
    const { title, body } = splitTitle(
      resolveBody(props.source, now, locale(), last && `[[${last}]]`),
    );
    return {
      title,
      body,
      tags: props.tags
        .map((tag) => resolveLine(tag, now, locale()))
        .filter((tag) => tag.trim() !== ""),
    };
  });
  const noteTitles = createMemo<ReadonlyMap<string, string>>(
    () => new Map(toNoteItems([...props.notes]).map((item) => [stem(item.filename), item.title])),
  );

  return (
    <NotePeek
      title={made().title}
      tags={made().tags}
      source={made().body}
      noteTitles={noteTitles()}
      onClose={() => props.onClose()}
    />
  );
}
