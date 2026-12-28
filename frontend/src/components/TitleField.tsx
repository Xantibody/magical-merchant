import type { JSX } from "@solidjs/web";
import { isImeComposing } from "../lib/ime";

interface TitleFieldProps {
  value: string;
  label: string;
  placeholder: string;
  readonly?: boolean;
  ref?: (el: HTMLTextAreaElement) => void;
  onInput: (value: string) => void;
  /** The title was changed and left. */
  onChange?: () => void;
  /** Enter: a title is one line, so what comes after it is the body. */
  onNext: () => void;
  /** The keys of a list called over the page, taken first. Returns whether the key was its own. */
  keys?: (e: KeyboardEvent) => boolean;
  onFocus?: () => void;
  onBlur?: () => void;
}

/** A keyboard on a phone can put a line break in without a key of its own to stop. */
const BREAKS = new Set(["insertLineBreak", "insertParagraph"]);

const joined = (text: string): string => text.replaceAll(/\s*\n\s*/gu, " ");

/** Pasted lines are one title, joined as an input joins them: the heading they become is one line. */
function joinLines(el: HTMLTextAreaElement): void {
  if (!el.value.includes("\n")) {
    return;
  }
  const caret = joined(el.value.slice(0, el.selectionStart)).length;
  el.value = joined(el.value);
  el.setSelectionRange(caret, caret);
}

/**
 * The title over a body being written, of a Note or of a template. It wraps where the heading it
 * becomes wraps, so a long one is read whole and nothing moves when writing starts.
 *
 * Its height comes from the same words laid under it (`data-title`, drawn in workspace.css).
 *
 * AIDEV-NOTE: not `field-sizing`, which older WebViews lack, nor a measured height, written while the IME composes
 */
export default function TitleField(props: TitleFieldProps): JSX.Element {
  return (
    <div class="detail-title-row" data-title={props.value}>
      <textarea
        rows={1}
        class="note-title-input"
        ref={(el) => props.ref?.(el)}
        aria-label={props.label}
        placeholder={props.placeholder}
        enterkeyhint="next"
        value={props.value}
        readonly={props.readonly}
        onFocus={() => props.onFocus?.()}
        onBlur={() => props.onBlur?.()}
        onInput={(e) => {
          joinLines(e.currentTarget);
          props.onInput(e.currentTarget.value);
        }}
        onChange={() => props.onChange?.()}
        onBeforeInput={(e) => {
          if (BREAKS.has(e.inputType)) {
            e.preventDefault();
            props.onNext();
          }
        }}
        onKeyDown={(e) => {
          // The Enter that ends IME conversion is the IME's (#102)
          if (props.keys?.(e) !== true && e.key === "Enter" && !isImeComposing(e)) {
            e.preventDefault();
            props.onNext();
          }
        }}
      />
    </div>
  );
}
