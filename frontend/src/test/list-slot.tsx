import type { JSX } from "@solidjs/web";
import { useShell } from "../lib/shell";

/**
 * Where a wide window's list is drawn, up the whole time: AppLayout has it only while the places
 * are up, and a screen's own tests are about the list rather than the call.
 */
export default function ListSlot(): JSX.Element {
  const shell = useShell();
  return <div ref={shell.setListSlot} />;
}
