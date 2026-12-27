import { createMemo, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FootSheet from "./FootSheet";
import PickRows from "./PickRows";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/ime";
import { runAs } from "../lib/pick";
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
  onSave: () => void;
  /** A function, so the editor is built once where it is placed. */
  tags: () => JSX.Element;
  rows: PickRow[];
  /** How far an on-screen keyboard reaches into the window. */
  lift: number;
  onClose: () => void;
}

/** The name as something to type into. It has the caret as soon as it is there. */
function NameField(props: {
  value: string;
  onInput: (value: string) => void;
  onEnter: () => void;
  onEscape?: () => void;
}): JSX.Element {
  return (
    <label class="pick-row">
      {t().templates.name}
      <input
        type="text"
        class="sheet-field"
        enterkeyhint="done"
        placeholder={t().templates.namePlaceholder}
        value={props.value}
        ref={(el) =>
          queueMicrotask(() => {
            el.focus();
            el.select();
          })
        }
        onInput={(e) => props.onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          // The keys that end a conversion are the IME's (#102)
          if (isImeComposing(e)) {
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            props.onEnter();
          } else if (e.key === "Escape" && props.onEscape) {
            // The sheet's own way out comes next. This press only puts the name back
            e.preventDefault();
            e.stopPropagation();
            props.onEscape();
          }
        }}
      />
    </label>
  );
}

/**
 * What an open template is besides its words: its name, the tags the notes made from it start
 * with, what it would make today, and the ways to be rid of it. Called up by the … at the foot or
 * ⌘., as an open note's is, and nothing of it is on the page otherwise.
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

  /** The way on, beside "close": the sheet covers the row that says "save" for the page. */
  const words = createMemo<PickRow[]>(() => {
    if (props.fresh) {
      return [{ id: "save", label: t().common.save, run: () => props.onSave() }];
    }
    const typed = renaming();
    return typed === null || typed === props.name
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
  });

  // The sheet goes first: what a row does is seen on the page
  const rows = createMemo(() =>
    props.rows.map((row) =>
      runAs(row, () => {
        props.onClose();
        row.run();
      }),
    ),
  );

  return (
    <FootSheet
      label={t().templates.panel}
      lift={props.lift}
      words={words()}
      onClose={() => props.onClose()}
    >
      <Show
        when={!props.fresh}
        fallback={
          <>
            <NameField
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
        }
      >
        <Show
          when={renaming() !== null}
          fallback={
            <button type="button" class="pick-row" onClick={() => setRenaming(props.name)}>
              {t().templates.name} <span class="pick-row-aside">{props.name}</span>
            </button>
          }
        >
          <NameField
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
          {/* The name is what the notes made from it carry, so what a new one costs is said
              before it is given */}
          <p class="sheet-line" data-tone={fault() === undefined ? undefined : "danger"}>
            {fault() ??
              (props.made > 0 ? t().templates.renameWarn(props.made) : t().templates.renameNone)}
          </p>
        </Show>
      </Show>
      {props.tags()}
      <PickRows rows={rows()} />
    </FootSheet>
  );
}
