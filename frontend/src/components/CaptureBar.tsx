import { createEffect, createMemo, createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import FieldRows from "./FieldRows";
import { createSheetPress } from "./SheetPress";
import { t } from "../lib/i18n";
import { isImeComposing } from "../lib/ime";
import type { PickRow } from "../lib/pick";
import { answers, calledIn, slashWord, wordFor } from "../lib/slash";
import { matchTagPrefix, sameTag, tagDraftAt } from "../lib/tags";
import type { TagCount } from "../lib/tags";

interface CaptureBarProps {
  /** Records into Scrawl whichever tab is open. */
  onSend: (text: string) => Promise<void>;
  /** ⌘Enter: the text becomes a Note's title and the Note opens to write. */
  onPromote: (text: string) => Promise<void>;
  onError: () => void;
  /** The tags used so far, offered as completions. */
  knownTags?: TagCount[];
  /** The rows of the / menu. */
  onSearch: () => void;
  onNewNote: () => void;
  /** A line taken back after sending comes back here, to be fixed and sent again (36). */
  refill?: { text: string } | null;
}

/** Past five lines the field scrolls: the list it writes into stays in sight above it. */
const MAX_ROWS = 5;
const MAX_SUGGESTIONS = 6;

/**
 * The half-typed capture. An entry is written only on send, so until then the text lived
 * in a signal alone and went with the process when the phone put the app away.
 * localStorage is synchronous and stays. It is never sent on its own: an entry is a
 * timestamped record, and a half-typed one is not what was meant. It waits for the return.
 */
const DRAFT_KEY = "scrawl-draft";

function readDraft(): string {
  try {
    return localStorage.getItem(DRAFT_KEY) ?? "";
  } catch {
    return "";
  }
}

/** Best-effort: a device without localStorage simply forgets the text with the process. */
function rememberDraft(value: string): void {
  try {
    if (value) {
      localStorage.setItem(DRAFT_KEY, value);
    } else {
      localStorage.removeItem(DRAFT_KEY);
    }
  } catch {
    // Quota exceeded, or no storage
  }
}

export default function CaptureBar(props: CaptureBarProps): JSX.Element {
  const [text, setText] = createSignal(readDraft());
  const [sending, setSending] = createSignal(false);
  /** Where the completion is anchored. Measured again whenever the cursor moves. */
  const [caret, setCaret] = createSignal(0);
  const [cursor, setCursor] = createSignal(0);
  const [dismissed, setDismissed] = createSignal(false);

  let textareaRef: HTMLTextAreaElement | undefined;

  /**
   * Whether the stylesheet sizes the line (`field-sizing`, Chrome 123 and Safari 26.2). Where it
   * does, the line grows within the layout a key causes anyway; measuring it here as well forced
   * a second, synchronous layout of the day list below on every key, IME composition included.
   */
  const sizesItself = CSS.supports("field-sizing", "content");

  /** Grows the height with the input where the browser cannot. Scrolls past the limit. */
  const autoGrow = (): void => {
    const el = textareaRef;
    if (sizesItself || !el) {
      return;
    }
    el.style.height = "auto";
    const drawn = getComputedStyle(el);
    const line = Number.parseFloat(drawn.lineHeight) || 24;
    const edges = Number.parseFloat(drawn.paddingTop) + Number.parseFloat(drawn.paddingBottom);
    el.style.height = `${Math.min(el.scrollHeight, line * MAX_ROWS + edges)}px`;
  };

  // A line taken back lands in the field as it was sent, caret at its end
  createEffect(
    () => props.refill,
    (refill) => {
      if (!refill) {
        return;
      }
      setText(refill.text);
      rememberDraft(refill.text);
      queueMicrotask(() => {
        autoGrow();
        textareaRef?.focus();
        textareaRef?.setSelectionRange(refill.text.length, refill.text.length);
      });
    },
    { defer: true },
  );

  const draft = createMemo(() => (dismissed() ? null : tagDraftAt(text(), caret())));

  const suggestions = createMemo<TagCount[]>(() => {
    const typing = draft();
    if (typing === null) {
      return [];
    }
    return matchTagPrefix(props.knownTags ?? [], typing).slice(0, MAX_SUGGESTIONS);
  });

  /**
   * The half-typed word can be committed as a new tag as it stands.
   * It is not new if a candidate differs only in case: listing it as well would
   * make creating a tag that already exists look like the thing to do.
   */
  const isNew = createMemo(() => {
    const typing = draft();
    return typing !== null && typing !== "" && !suggestions().some((s) => sameTag(s.tag, typing));
  });

  /** The line is the command, so choosing it leaves nothing to record. */
  const instead = (run: () => void) => (): void => {
    setText("");
    rememberDraft("");
    queueMicrotask(autoGrow);
    run();
  };

  /**
   * AIDEV-NOTE: filtered by what the rows are called alone, and a word that is none closes the menu.
   * Reading `/tmp` as a search instead would take a line away from the person recording it.
   */
  const menu = createMemo<PickRow[]>(() => {
    const word = dismissed() ? undefined : slashWord(text());
    if (word === undefined) {
      return [];
    }
    const acts = [
      { id: "search", act: () => props.onSearch() },
      { id: "note", act: () => props.onNewNote() },
    ] as const;
    return acts
      .filter(({ id }) =>
        answers(
          word,
          calledIn((table) => table.capture.menu[id]),
        ),
      )
      .map(({ id, act }) => {
        const { name } = t().capture.menu[id];
        return { id, label: name, aside: wordFor(id, name), run: instead(act) };
      });
  });

  const complete = (tag: string): void => {
    const typing = draft();
    if (typing === null) {
      return;
    }
    const at = caret();
    const start = at - typing.length;
    const completed = `${text().slice(0, start)}${tag} ${text().slice(at)}`;
    setText(completed);
    setDismissed(true);
    queueMicrotask(() => {
      const to = start + tag.length + 1;
      textareaRef?.setSelectionRange(to, to);
      textareaRef?.focus();
      autoGrow();
    });
  };

  const tagRows = createMemo<PickRow[]>(() => {
    const typing = draft() ?? "";
    const rows: PickRow[] = suggestions().map(({ tag }) => ({
      id: tag,
      label: `#${tag}`,
      run: () => complete(tag),
    }));
    return isNew()
      ? [...rows, { id: "+new", label: t().capture.newTag(typing), run: () => complete(typing) }]
      : rows;
  });

  /** What the word being typed could be. */
  const rows = createMemo(() => (menu().length > 0 ? menu() : tagRows()));

  const submit = async (handOver: (text: string) => Promise<void>): Promise<void> => {
    const submitted = text();
    const trimmed = submitted.trim();
    if (!trimmed || sending()) {
      return;
    }
    setSending(true);
    try {
      await handOver(trimmed);
      if (text() === submitted) {
        setText("");
        rememberDraft("");
        setDismissed(false);
        queueMicrotask(autoGrow);
      }
    } catch {
      props.onError();
    } finally {
      setSending(false);
    }
  };

  /**
   * Records, then hands the focus back to the field: the next line can follow at once, and on a
   * phone the keyboard stays up. A promotion leaves the screen instead, so it does not.
   */
  const send = async (): Promise<void> => {
    await submit(props.onSend);
    textareaRef?.focus();
  };

  /**
   * Send slid up (5): the ⌘Enter a phone has no key for, as one row over the thumb. Letting go
   * on send always records, however slow the press: it is the app's most frequent act, and a
   * firm tap must never hold a line back. A slide up, or a press held long enough to show the
   * row, offers the Note; letting go off both keeps the line in the field.
   */
  const sendPress = createSheetPress({
    holdMs: 320,
    slideOpens: true,
    label: () => t().capture.send,
    tap: () => {
      void send();
    },
    rows: () => [
      {
        id: "note",
        label: t().reach.asNote,
        run: () => {
          void submit(props.onPromote);
        },
      },
    ],
    // The line it is about stays in sight under the row
    foot: () => (
      <>
        <span class="foot-word foot-word--first">{t().capture.send}</span>
        <span class="foot-said">{text()}</span>
      </>
    ),
  });

  const trackCaret = (el: HTMLTextAreaElement): void => {
    setCaret(el.selectionStart);
    setCursor(0);
  };

  const onKeyDown = (e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }): void => {
    // During a conversion every key is the IME's: Enter ends it, the arrows choose (#102)
    if (isImeComposing(e)) {
      return;
    }
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit(props.onPromote);
      return;
    }
    if (rows().length > 0) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setCursor((c) => Math.min(c + 1, rows().length - 1));
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setCursor((c) => Math.max(c - 1, 0));
        return;
      }
      // While a list is open, Enter picks from it. Recording waits until it closes
      if ((e.key === "Enter" || e.key === "Tab") && !e.shiftKey) {
        e.preventDefault();
        rows()[cursor()]?.run();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setDismissed(true);
        return;
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div class="capture-bar">
      {/* It stands where the word at the foot does, for as long as there is a line to send
          (foot.css): the thumb learns one place, and nothing is drawn at the right */}
      <Show when={text().trim() !== ""}>
        <button
          type="button"
          class="foot-word foot-word--first capture-send sheet-trigger"
          disabled={sending()}
          {...sendPress.handlers}
          // The press must not take the focus: on a phone that drops the keyboard, and the
          // field the next line goes into would have to be found again
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            if (sendPress.shouldClick()) {
              void send();
            }
          }}
        >
          {t().capture.send}
        </button>
        {sendPress.view()}
      </Show>

      <div class="capture-field under-board">
        <Show when={rows().length > 0}>
          <div class="over-field board">
            <FieldRows
              label={menu().length > 0 ? t().capture.menuLabel : t().capture.suggestLabel}
              rows={rows()}
              at={cursor()}
            />
          </div>
        </Show>
        <textarea
          ref={textareaRef}
          rows={1}
          class="capture-input"
          aria-label={t().capture.label}
          placeholder={t().capture.placeholder}
          value={text()}
          onInput={(e) => {
            setText(e.currentTarget.value);
            rememberDraft(e.currentTarget.value);
            setDismissed(false);
            trackCaret(e.currentTarget);
            autoGrow();
          }}
          onClick={(e) => trackCaret(e.currentTarget)}
          onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
        />
      </div>
    </div>
  );
}
