import { createMemo, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import SheetField from "./SheetField";
import ThingSheet from "./ThingSheet";
import { t } from "../lib/i18n";
import type { PickRow } from "../lib/pick";

interface TemplateSheetProps {
  /** Its filename without the suffix, which is what the notes made from it carry. */
  name: string;
  /** Never saved yet: the name is asked for, and nothing hangs on it that a rename would cut. */
  fresh: boolean;
  /** A new one's name as it is typed. */
  onName: (name: string) => void;
  /** A new one's name is done: on to the page. */
  onNamed: () => void;
  /** Why a new one cannot be saved under the name it has. */
  nameFault?: string;
  /** Renames a saved one. Resolves to what stopped it, in words, or to nothing. */
  onRename: (name: string) => Promise<string | undefined>;
  /** How many notes were made from it: the ones a rename cuts off. */
  made: number;
  /** There is something to save, which the page says too, under the sheet. */
  unsaved: boolean;
  onSave: () => void;
  /** A function, so the editor is built once where it is placed. */
  tags: () => JSX.Element;
  rows: PickRow[];
  /** How far an on-screen keyboard reaches into the window. */
  lift: number;
  onClose: () => void;
}

/**
 * What a template is besides its words: its name, the tags the notes made from it start with, what
 * it would make today, and the ways to be rid of it. Called up by the … at the foot, ⌘. or a stroke
 * to the left on its row, and nothing of it is on the page otherwise. What a note can be asked comes
 * out under its title instead: here the title is a field, and a press on it writes there.
 */
export default function TemplateSheet(props: TemplateSheetProps): JSX.Element {
  /** The new name being typed, or null while it is only read. */
  const [renaming, setRenaming] = createSignal<string | null>(null);
  const [fault, setFault] = createSignal<string | undefined>();

  const stopRenaming = (): void => {
    setRenaming(null);
    setFault(undefined);
  };
  const rename = async (): Promise<void> => {
    const stopped = await props.onRename(renaming() ?? props.name);
    if (stopped === undefined) {
      stopRenaming();
    } else {
      setFault(stopped);
    }
  };

  /** The way on from what is typed here: the sheet covers the row that says "save" for the page. */
  const words = createMemo<PickRow[]>(() => {
    const typed = renaming();
    if (typed !== null) {
      return typed === props.name
        ? []
        : [
            {
              id: "rename",
              label: t().templates.rename,
              run: () => {
                void rename();
              },
            },
          ];
    }
    return props.unsaved ? [{ id: "save", label: t().common.save, run: () => props.onSave() }] : [];
  });

  /** The name turns into its field where it stands, so the row that asks for it goes meanwhile. */
  const rows = createMemo<PickRow[]>(() =>
    props.fresh || renaming() !== null
      ? props.rows
      : [
          {
            id: "rename",
            label: t().templates.rename,
            does: "changes",
            stays: true,
            run: () => setRenaming(props.name),
          },
          ...props.rows,
        ],
  );

  const named = (): JSX.Element => (
    <>
      <SheetField
        first
        label={t().templates.name}
        placeholder={t().templates.namePlaceholder}
        value={props.name}
        onInput={(value) => props.onName(value)}
        onEnter={() => props.onNamed()}
      />
      <Show when={props.nameFault}>
        {(why) => (
          <p class="sheet-line" data-tone="danger" role="alert">
            {why()}
          </p>
        )}
      </Show>
    </>
  );
  const renamed = (): JSX.Element => (
    <>
      <SheetField
        first
        label={t().templates.name}
        placeholder={t().templates.namePlaceholder}
        value={renaming() ?? ""}
        onInput={(value) => {
          setRenaming(value);
          setFault(undefined);
        }}
        onEnter={() => {
          void rename();
        }}
        onEscape={stopRenaming}
      />
      {/* The name is what the notes made from it carry, so what a new one costs is said before it
          is given */}
      <p class="sheet-line" data-tone={fault() === undefined ? undefined : "danger"}>
        {fault() ??
          (props.made > 0 ? t().templates.renameWarn(props.made) : t().templates.renameNone)}
      </p>
    </>
  );

  return (
    <ThingSheet
      label={t().templates.panel}
      title={props.fresh || renaming() !== null ? undefined : props.name}
      facts={
        <>
          <Show when={props.fresh}>{named()}</Show>
          <Show when={renaming() !== null}>{renamed()}</Show>
          {props.tags()}
        </>
      }
      words={words()}
      rows={rows()}
      lift={props.lift}
      onClose={() => props.onClose()}
    />
  );
}
