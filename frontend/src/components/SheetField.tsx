import type { JSX } from "@solidjs/web";
import { isImeComposing } from "../lib/ime";

interface SheetFieldProps {
  label: string;
  value: string;
  onInput?: (value: string) => void;
  onEnter?: () => void;
  /** Its own way out, before the sheet's. Without one Escape puts the sheet away. */
  onEscape?: () => void;
  placeholder?: string;
  /** Not shown as it is typed. */
  secret?: boolean;
  /** Read and copied, not typed: the caret takes all of it. */
  readonly?: boolean;
  /** It is what the sheet was called for: it has the caret, with what is in it chosen. */
  first?: boolean;
}

/** A row of a sheet that is typed into: its name, and the words right after it with no box. */
export default function SheetField(props: SheetFieldProps): JSX.Element {
  const take = (el: HTMLInputElement): void => {
    if (props.first) {
      queueMicrotask(() => {
        el.focus();
        el.select();
      });
    }
  };
  return (
    <label class="pick-row">
      {props.label}
      <input
        type={props.secret ? "password" : "text"}
        class="sheet-field"
        enterkeyhint="done"
        placeholder={props.placeholder}
        value={props.value}
        readonly={props.readonly}
        autocomplete="off"
        autocapitalize="off"
        autocorrect="off"
        spellcheck={false}
        ref={take}
        onFocus={(e) => {
          if (props.readonly) {
            e.currentTarget.select();
          }
        }}
        onInput={(e) => props.onInput?.(e.currentTarget.value)}
        onKeyDown={(e) => {
          // The keys that end a conversion are the IME's (#102)
          if (isImeComposing(e)) {
            return;
          }
          if (e.key === "Enter" && props.onEnter) {
            e.preventDefault();
            props.onEnter();
          } else if (e.key === "Escape" && props.onEscape) {
            // The sheet's own way out comes next. This press only puts the words back
            e.preventDefault();
            e.stopPropagation();
            props.onEscape();
          }
        }}
      />
    </label>
  );
}
