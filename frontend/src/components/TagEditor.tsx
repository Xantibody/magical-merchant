import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/ime";
import { addTag } from "../lib/note-meta";
import { isNewTag, normalizeTag, sameTag, suggestTags } from "../lib/tags";
import type { TagCount } from "../lib/tags";
import "../styles/tag-editor.css";

/** How many used tags are offered. More reads as a list to study, not a hint. */
const MAX_SUGGESTIONS = 5;

/** A press on a tag or an × must not blur the field first, or the editing would end. */
function keepFocus(e: MouseEvent): void {
  e.preventDefault();
}

interface TagEditorProps {
  /** Every tag the note carries: the frontmatter's and the body's `#tag`s together. */
  tags: string[];
  /**
   * The frontmatter's tags, the only ones this can change. Undefined until they are read: an
   * edit made before that would write back a list missing the tags not yet known.
   */
  own?: string[];
  /** Tags used anywhere, most used first. */
  known: TagCount[];
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  /** The frontmatter's new tags. */
  onChange: (tags: string[]) => void;
  /**
   * A tag just left through its ×, and the place it stood in the frontmatter's list. A note is
   * written at once and offers it back; a template is not until it is saved.
   */
  onRemoved?: (tag: string, at: number) => void;
  /** A tag was pressed: look for what else carries it. */
  onFind: (tag: string) => void;
}

/**
 * An open note's tags: the words, and a + that changes them. A word looks for what else carries
 * it, as it does wherever a tag is read. The + brings the field, the × beside each tag that can
 * go, and the tags already in use.
 *
 * A tag written in the body as `#tag` shows too, but it has no ×: it lives in the body, and
 * the only honest way to remove it is there.
 */
export default function TagEditor(props: TagEditorProps): JSX.Element {
  const [query, setQuery] = createSignal("");
  const [active, setActive] = createSignal(0);
  let input: HTMLInputElement | undefined;

  const isOwn = (tag: string): boolean => props.own?.some((own) => sameTag(own, tag)) ?? false;

  const suggestions = createMemo<TagCount[]>(() =>
    suggestTags(props.known, props.tags, query(), MAX_SUGGESTIONS),
  );
  const offerNew = createMemo<boolean>(() => isNewTag(props.known, props.tags, query()));
  const rows = (): number => suggestions().length + (offerNew() ? 1 : 0);

  const start = (): void => {
    setQuery("");
    setActive(0);
    props.onEditingChange(true);
  };

  const stop = (): void => {
    setQuery("");
    props.onEditingChange(false);
  };

  const add = (tag: string): void => {
    const { own } = props;
    if (!own) {
      return;
    }
    const next = addTag(own, tag);
    setQuery("");
    setActive(0);
    if (next !== own) {
      props.onChange(next);
    }
  };

  const remove = (tag: string): void => {
    const { own } = props;
    if (own) {
      // A pressed × goes with its tag. Focus has to move first: it would otherwise fall to the
      // page, and the editing with it
      input?.focus();
      const at = own.findIndex((kept) => sameTag(kept, tag));
      props.onChange(own.filter((kept) => !sameTag(kept, tag)));
      props.onRemoved?.(tag, at);
    }
  };

  /** Moving among the field, the tags and their × is still editing; anywhere else ends it. */
  const onBlur = (e: FocusEvent): void => {
    const next = e.relatedTarget;
    if (!(next instanceof Element && next.closest(".tag-editor"))) {
      stop();
    }
  };

  const pick = (index: number): void => {
    const picked = suggestions()[index];
    add(picked ? picked.tag : normalizeTag(query()));
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    // The Enter that ends IME conversion is the IME's. It does not add a tag (#102)
    if (isImeComposing(e)) {
      return;
    }
    if (e.key === "ArrowDown" && rows() > 0) {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, rows() - 1));
    } else if (e.key === "ArrowUp" && rows() > 0) {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (rows() > 0) {
        pick(active());
      }
    } else if (e.key === "Escape") {
      // The first Esc belongs to the field. The sheet waits for the next one
      e.preventDefault();
      e.stopPropagation();
      stop();
    }
  };

  // The field opens disabled until the frontmatter's tags are read, and a disabled field cannot
  // take the caret. It is handed over the moment it can type
  createEffect(
    () => props.editing && props.own !== undefined,
    (ready) => {
      if (ready) {
        queueMicrotask(() => input?.focus());
      }
    },
  );

  const word = (tag: string): JSX.Element => (
    <span class="sheet-own">
      {/* A template's `{{date}}` is a tag only once a note is made from it: nothing carries it */}
      <Show when={!tag.includes("{{")} fallback={<span class="sheet-word">#{tag}</span>}>
        <button
          type="button"
          class="sheet-word"
          title={isOwn(tag) ? undefined : t().tags.fromBody}
          onMouseDown={keepFocus}
          onClick={() => props.onFind(tag)}
        >
          #{tag}
        </button>
      </Show>
      <Show when={props.editing && isOwn(tag)}>
        <button
          type="button"
          class="sheet-own-remove"
          aria-label={t().meta.removeTag(tag)}
          onMouseDown={keepFocus}
          onClick={() => remove(tag)}
          onBlur={onBlur}
        >
          <Icon name="x" size={14} />
        </button>
      </Show>
    </span>
  );

  return (
    <div class="sheet-words tag-editor" role="group" aria-label={t().common.tags}>
      <For each={props.tags}>{word}</For>
      <Show
        when={props.editing}
        fallback={
          <>
            {/* With none yet, the + alone would not say what it adds */}
            <Show when={props.tags.length === 0}>
              <span class="tag-editor-hash" aria-hidden="true">
                #
              </span>
            </Show>
            <button
              type="button"
              class="sheet-word sheet-word--ask"
              aria-label={t().tags.add}
              title={t().tags.add}
              onClick={start}
            >
              <Icon name="plus" size={20} aria-hidden="true" />
            </button>
          </>
        }
      >
        <label class="tag-editor-field">
          <span aria-hidden="true">#</span>
          <input
            type="text"
            class="tag-editor-input"
            aria-label={t().tags.add}
            disabled={!props.own}
            value={query()}
            ref={(el) => {
              input = el;
            }}
            onInput={(e) => {
              setQuery(e.currentTarget.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
            onBlur={onBlur}
          />
        </label>
        <Show when={rows() > 0}>
          <div
            class="sheet-words tag-editor-offered"
            role="listbox"
            aria-label={t().tags.suggestLabel}
          >
            <For each={suggestions()}>
              {(suggestion, i) => (
                <button
                  type="button"
                  role="option"
                  aria-selected={active() === i() ? "true" : "false"}
                  class="sheet-word"
                  onMouseDown={keepFocus}
                  onClick={() => add(suggestion.tag)}
                >
                  #{suggestion.tag}
                </button>
              )}
            </For>
            <Show when={offerNew()}>
              <button
                type="button"
                role="option"
                aria-selected={active() === suggestions().length ? "true" : "false"}
                class="sheet-word"
                onMouseDown={keepFocus}
                onClick={() => add(query())}
              >
                {t().tags.addNew(normalizeTag(query()))}
              </button>
            </Show>
          </div>
        </Show>
      </Show>
    </div>
  );
}
