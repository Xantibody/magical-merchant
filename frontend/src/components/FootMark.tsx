import { omit, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import Icon from "./Icon";
import type { IconName } from "../lib/icons";

/** How large a mark is drawn, beside words of 15px. */
export const MARK_PX = 22;

interface FootMarkProps extends JSX.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  /** What it is called: a reader's word for it, and a pointer's when it rests there. */
  label: string;
  /** Its key, after it for as long as the keys are asked for. */
  aside?: string;
}

/**
 * Something that is done, as a picture instead of a word: one that means the same everywhere (a
 * pencil, a bin, a ×), or one of the few on the line under a title, where each stands for what it
 * brings out (its tags, what points here, its map). Everything else is a word.
 */
export default function FootMark(props: FootMarkProps): JSX.Element {
  const rest = omit(props, "icon", "label", "aside", "class");
  return (
    <button
      type="button"
      class={["foot-mark", props.class]}
      aria-label={[props.label, props.aside].filter(Boolean).join(" ")}
      title={props.label}
      {...rest}
    >
      <Icon name={props.icon} size={MARK_PX} aria-hidden="true" />
      <Show when={props.aside}>{(aside) => <span class="pick-row-aside">{aside()}</span>}</Show>
    </button>
  );
}

/** The short line on the row at the foot, between the way out and what is done here. */
export function FootSplit(props: { class?: string }): JSX.Element {
  return <span class={["foot-split", props.class]} aria-hidden="true" />;
}
