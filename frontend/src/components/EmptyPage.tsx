import type { JSX } from "@solidjs/web";

/** What a page says while there is nothing yet to stand on it. */
export default function EmptyPage(props: { words: string; hint: string }): JSX.Element {
  return (
    <div class="page-empty">
      <p class="page-empty-title">{props.words}</p>
      <p class="page-empty-body">{props.hint}</p>
    </div>
  );
}
