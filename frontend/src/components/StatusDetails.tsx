import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import type { IconName } from "./Icon";
import { useShell } from "../lib/shell";
import type { NoteState } from "../lib/shell";
import { saveLine } from "../lib/state-words";
import { t } from "../lib/i18n";
import { MODE_LABELS, ROUTES } from "../lib/routes";

interface LinksProps {
  onScrawl: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onKeys: () => void;
}

/** The way around without a key, at the foot of the status details. */
export function StatusLinks(props: LinksProps): JSX.Element {
  return (
    <>
      <button type="button" class="status-link" onClick={() => props.onScrawl()}>
        {MODE_LABELS[ROUTES.SCRAWL]}
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" class="status-link" onClick={() => props.onSearch()}>
        {t().header.search}
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" class="status-link" onClick={() => props.onSettings()}>
        {t().header.settings}
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" class="status-link" onClick={() => props.onKeys()}>
        {t().status.keys}
      </button>
    </>
  );
}

/** A state that is on. Pressing it leads to its switch in the panel. */
function StateRow(props: { icon: IconName; label: string; onOpen: () => void }): JSX.Element {
  return (
    <button type="button" class="status-details-row" onClick={() => props.onOpen()}>
      <Icon name={props.icon} size={13} />
      {props.label}
    </button>
  );
}

/**
 * The open note's part of the details: everything the bottom bar used to carry. ADR 0011 names
 * only the save time and the revert; the version, the commit and the states that are on have
 * no other home while the writing screen keeps the panel shut (ADR 0012).
 */
function NoteDetails(props: { note: NoteState; run: (action: () => void) => void }): JSX.Element {
  const note = (): NoteState => props.note;
  return (
    <>
      <Show when={note().version}>
        {(version) => <p class="status-details-line">{version()}</p>}
      </Show>
      <Show when={note().comparing}>
        {(comparing) => (
          <StateRow
            icon="clock-counter-clockwise"
            label={comparing()}
            onOpen={() => props.run(note().openHistory)}
          />
        )}
      </Show>
      <Show when={note().map}>
        <StateRow
          icon="tree-structure"
          label={t().notes.map}
          onOpen={() => props.run(note().openSettings)}
        />
      </Show>
      <Show when={note().examples}>
        <StateRow
          icon="file-text"
          label={t().notes.examples}
          onOpen={() => props.run(note().openSettings)}
        />
      </Show>
      <Show when={note().canCommit}>
        <button type="button" class="status-details-row" onClick={() => props.run(note().commit)}>
          <Icon name="book-bookmark" size={13} />
          {t().codex.commit}
        </button>
      </Show>
      <Show when={note().canRevert}>
        <button type="button" class="status-details-row" onClick={() => props.run(note().revert)}>
          <Icon name="arrow-counter-clockwise" size={13} />
          {t().notes.revert}
        </button>
      </Show>
    </>
  );
}

/** What is kept and what is on, above the sync's own details. */
export function StatusDetails(props: { onClose: () => void }): JSX.Element {
  const shell = useShell();
  const save = (): string => saveLine(shell.saveState().status, shell.saveState().at);
  const run = (action: () => void): void => {
    props.onClose();
    action();
  };

  return (
    <div class="status-details">
      <Show when={save()}>{(line) => <p class="status-details-save">{line()}</p>}</Show>
      <Show when={shell.noteState()}>{(note) => <NoteDetails note={note()} run={run} />}</Show>
    </div>
  );
}
