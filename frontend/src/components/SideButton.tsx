import { Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import { SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem } from "./ui/sidebar";
import { onRowStroke } from "../lib/palm-gestures";

interface SideButtonProps {
  /** Its own words, on one line. */
  children: JSX.Element;
  /** More of it under them, a step quieter. */
  below?: JSX.Element;
  /** What is said of it at the right: the surface it is on, that it is not saved. */
  side?: string;
  /** The one you are on, or the one Enter opens. It alone stands on a ground of its own. */
  here?: boolean;
  /** You are on it: said to a reader too. */
  current?: boolean;
  tone?: "danger";
  /** What the column finds the row by, to drop something on. */
  id?: string;
  onPress: () => void;
  /** Calls up what can be done with it, by a stroke to the left. */
  onAsk?: () => void;
}

/** One row of the column at the left, whatever it names: a Note, a place, what a search found. */
export default function SideButton(props: SideButtonProps): JSX.Element {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        isActive={props.here}
        aria-current={props.current ? "page" : undefined}
        data-id={props.id}
        data-tone={props.tone}
        data-swipe={props.onAsk ? "" : undefined}
        ref={onRowStroke(() => props.onAsk?.())}
        onClick={() => props.onPress()}
      >
        <span class="side-words">
          <span class="side-name">{props.children}</span>
          <Show when={props.below}>{(below) => <span class="side-below">{below()}</span>}</Show>
        </span>
        <Show when={props.side}>
          {(side) => (
            <>
              {/* The space is for whoever hears the row: drawn, the gap is the row's own */}{" "}
              <SidebarMenuBadge>{side()}</SidebarMenuBadge>
            </>
          )}
        </Show>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}
