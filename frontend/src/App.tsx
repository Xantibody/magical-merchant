import { lazy, Loading } from "solid-js";
import type { JSX } from "@solidjs/web";
import { createRouter } from "@solidjs/router";
import AppLayout from "./layouts/AppLayout";
import Scrawl from "./views/Scrawl";
import { ROUTES } from "./lib/routes";

// Views not shown at startup are lazy-loaded to keep the initial bundle small.
// Workspace drags in Milkdown + ProseMirror + Shiki; taking it out alone
// greatly reduces the JS parsed at startup.
const Workspace = lazy(() => import("./views/Workspace"));
// Codex is another face of the same Workspace. Only the directory it reads differs;
// once open, writing works the same, so there are not two screens
const Codex = (): JSX.Element => <Workspace kind="codex" />;
const Settings = lazy(() => import("./views/Settings"));
// The Browse screen. Not something visible at startup
const Browse = lazy(() => import("./views/Browse"));
// Template management is a screen under Settings. Even fewer people open it,
// so it is not prefetched either
const Templates = lazy(() => import("./views/Templates"));

// In exchange for the lazy loading, read them in the background once startup settles.
// Without this, the first opening of the Note tab has a loading wait in the way
function prefetchLazyViews(): void {
  const idle: (task: () => void) => unknown =
    typeof requestIdleCallback === "function"
      ? requestIdleCallback
      : (task) => setTimeout(task, 2000);
  idle(() => {
    void import("./views/Workspace");
    void import("./views/Settings");
    void import("./views/Browse");
  });
}

const Router = createRouter({
  routes: [
    { path: ROUTES.SCRAWL, component: Scrawl },
    { path: ROUTES.NOTES, component: Workspace },
    { path: ROUTES.CODEX, component: Codex },
    { path: ROUTES.BROWSE, component: Browse },
    { path: ROUTES.SETTINGS, component: Settings },
    { path: ROUTES.TEMPLATES, component: Templates },
  ],
});

export default function App(): JSX.Element {
  prefetchLazyViews();
  return (
    <Router>
      {(props) => (
        <AppLayout>
          {/* The chrome is up while the first screen's chunk loads. A move from one screen to
              another keeps the old one until the new one is there */}
          <Loading>{props.children}</Loading>
        </AppLayout>
      )}
    </Router>
  );
}
