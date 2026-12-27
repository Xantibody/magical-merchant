import { createRouter, memoryHistory } from "@solidjs/router";
import type { MemoryHistoryAdapter } from "@solidjs/router";
import type { Component } from "solid-js";
import type { JSX } from "@solidjs/web";

/** Where a router under test stands. It never touches the address of the page the tests run in. */
export type TestHistory = MemoryHistoryAdapter;

interface TestRouterProps {
  /** What stands at each path. `*` is any path. */
  screens: Record<string, Component>;
  /** Pass one to choose where it starts, or to read where it went. Left out, it starts at `/`. */
  history?: TestHistory;
  /** What the app would draw around every screen. */
  root?: Component<{ children?: JSX.Element }>;
}

/** The app's router over `screens`, for a component that only works inside one. */
export function TestRouter({
  screens,
  history = memoryHistory(),
  root,
}: TestRouterProps): JSX.Element {
  const Router = createRouter({
    routes: Object.entries(screens).map(([path, component]) => ({ path, component })),
    history,
  });
  const Root = root ?? ((props: { children?: JSX.Element }): JSX.Element => props.children);
  return <Router>{(props) => <Root>{props.children}</Root>}</Router>;
}
