import type { JSX } from "@solidjs/web";
import { useShell } from "../lib/shell";

/** The place on the row at the foot that AppLayout hands a screen, for one mounted without it. */
export default function FootSlot(): JSX.Element {
  const shell = useShell();
  return <div class="foot-slot" ref={shell.setPlacesSlot} />;
}
