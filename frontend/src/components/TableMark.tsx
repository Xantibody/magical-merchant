import { createSignal, Show } from "solid-js";
import type { JSX } from "@solidjs/web";
import type { Editor } from "@milkdown/kit/core";
import { isInTable } from "@milkdown/kit/prose/tables";
import FootMark from "./FootMark";
import { followState } from "../lib/follow-state";
import { t } from "../lib/i18n";

interface TableMarkProps {
  editor: Editor;
  /** Asks the table the caret is in (`TableSheet.tsx`). */
  onPress: () => void;
}

/**
 * The one thing about the writing that a keyboard has no key for: a row or a column more in the
 * table the caret is in. It stands on the row at the foot only while there is such a table.
 */
export default function TableMark(props: TableMarkProps): JSX.Element {
  const [inside, setInside] = createSignal(false);
  followState(
    () => props.editor,
    (state) => setInside(state !== null && isInTable(state)),
  );

  return (
    <Show when={inside()}>
      <FootMark
        icon="table"
        label={t().editor.table}
        class="foot-near"
        // What it asks about is where the caret is, so the caret stays there
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => props.onPress()}
      />
    </Show>
  );
}
