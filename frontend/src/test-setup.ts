/**
 * Tests run in Japanese.
 *
 * The language comes from the device settings (`i18n.ts`), so left alone, a test
 * that looks at screen text changes its result with the language of the device
 * it runs on. It is fixed here, and only a test that wants English says
 * `setLocale("en")` itself.
 */

import { configure } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { beforeEach } from "vitest";
import { setLocale } from "./lib/i18n";

// A press by hand is drawn before the next one can come. `fireEvent` returns in the same
// breath, before Solid has drawn anything, so it draws here
configure({
  eventWrapper: (fire) => {
    const kept = fire();
    flush();
    return kept;
  },
});

beforeEach(() => {
  setLocale("ja");
  flush();
});
