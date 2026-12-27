import { flush } from "solid-js";

/**
 * `made`, with every function of it drawing what it changed before it returns, as each press of
 * a person's is drawn before the next. A signal reads as its old value until then, so a test that
 * calls and looks in one breath would look too early.
 */
export function landing<T extends object>(made: T): T {
  const entries = Object.entries(made).map(([name, value]) => [
    name,
    typeof value === "function"
      ? (...args: unknown[]): unknown => {
          const result: unknown = value(...args);
          flush();
          return result;
        }
      : value,
  ]);
  return { ...made, ...Object.fromEntries(entries) };
}

/** Everything already on its way has landed and is drawn: a mocked answer, and what it changed. */
export async function landed(): Promise<void> {
  // oxlint-disable-next-line promise/avoid-new
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  flush();
}
