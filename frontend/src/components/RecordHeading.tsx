import type { JSX } from "@solidjs/web";

/** What a few records stand under, a day or a month: one short line, and nothing counted. */
export default function RecordHeading(props: { words: string }): JSX.Element {
  return (
    <header class="record-heading">
      <h2 class="record-heading-label">{props.words}</h2>
    </header>
  );
}
