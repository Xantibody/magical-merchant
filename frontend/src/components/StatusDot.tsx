import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import type { IconName } from "./Icon";
import { useShell } from "../lib/shell";
import type { NoteState } from "../lib/shell";
import type { SaveStatus } from "../lib/note-session";
import type { SyncStatus } from "../lib/sync";
import { t } from "../lib/i18n";
import { MODE_LABELS, ROUTES } from "../lib/routes";
import { shortcutLabel } from "../lib/shortcuts";

/** What the dot says: everything landed, something is on its way, or something failed. */
export type DotTone = "ok" | "busy" | "failed";

/**
 * Folds the save and the sync into one of three tones. A failure wins over work in flight,
 * because a red dot is the only one that asks for anything. `needs-setup` is not a failure:
 * a device that never asked for sync would otherwise stay red forever. Neither is `offline`: it
 * passes without the user, and until then the sync is still to come, which is what grey says.
 */
export function dotTone(save: SaveStatus, sync: SyncStatus): DotTone {
  if (save === "failed" || sync === "error" || sync === "no-key") {
    return "failed";
  }
  if (save === "saving" || sync === "syncing" || sync === "offline") {
    return "busy";
  }
  return "ok";
}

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

/** The sync half of the status in words. Empty where there is nothing to say yet. */
export function syncLine(sync: SyncStatus): string {
  switch (sync) {
    case "syncing": {
      return t().sync.syncing;
    }
    case "error": {
      return t().sync.failed;
    }
    case "offline": {
      return t().sync.offline;
    }
    case "no-key": {
      return t().sync.noKey;
    }
    case "needs-setup": {
      // This device keeps everything to itself: no sync to speak of
      return "";
    }
    default: {
      // success, and idle (set up, nothing in flight): the details say the same
      return t().sync.synced;
    }
  }
}

function saveLine(status: SaveStatus, at: string): string {
  switch (status) {
    case "saving": {
      return t().common.saving;
    }
    case "failed": {
      return t().status.saveFailed;
    }
    case "saved":
    case "savedAt": {
      return t().notes.savedAt(at);
    }
    default: {
      return "";
    }
  }
}

/**
 * What failed, in words, or an empty string. It is all the page itself says of the state
 * (`FootLine`): while everything is kept there is nothing to do, so nothing is drawn. The save
 * comes first, because words that did not land are lost sooner than words that did not travel.
 */
export function faultWords(save: SaveStatus, sync: SyncStatus): string {
  if (dotTone(save, sync) !== "failed") {
    return "";
  }
  return save === "failed" ? t().status.saveFailed : syncLine(sync);
}

/**
 * The whole state in one line, for the last row of a wide window's board. The time is the save's:
 * it is the half that changes while you write.
 */
export function stateWords(save: { status: SaveStatus; at: string }, sync: SyncStatus): string {
  const tone = dotTone(save.status, sync);
  if (tone === "failed") {
    return faultWords(save.status, sync);
  }
  if (tone === "busy") {
    return sync === "offline" ? t().sync.offline : t().status.busy;
  }
  const kept = sync === "needs-setup" ? t().common.saved : t().status.ok;
  const landed = save.status === "savedAt" || save.status === "saved";
  return landed ? `${kept} ${save.at}` : kept;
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
 * no other home while the writing screen keeps the meta line and the panel shut (ADR 0012).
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
        <button
          type="button"
          class="status-details-row"
          data-hint-key={shortcutLabel("codexCommit")}
          onClick={() => props.run(note().commit)}
        >
          <Icon name="book-bookmark" size={13} />
          {t().codex.commit}
        </button>
      </Show>
      <Show when={note().canRevert}>
        <button
          type="button"
          class="status-details-row"
          data-hint-key={shortcutLabel("noteRevert")}
          onClick={() => props.run(note().revert)}
        >
          <Icon name="arrow-counter-clockwise" size={13} />
          {t().notes.revert}
        </button>
      </Show>
    </>
  );
}

/** What pressing the dot adds above the sync details. */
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
