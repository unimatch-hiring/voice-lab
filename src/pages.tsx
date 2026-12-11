import type { ReactElement } from "react";
import { App } from "./App";
import { Admin } from "./Admin";
import { Parent } from "./Parent";
import { LipSyncBench } from "./bench/LipSyncBench";
import { pickRoute, type Route } from "./lib/route";

const pages: Record<Route, () => ReactElement> = {
  app: () => <App />,
  admin: () => <Admin />,
  "admin-unavailable": () => <p>The admin page is not available in a preview.</p>,
  bench: () => <LipSyncBench />,
  // Outside App on purpose: App holds the token gate, and a parent has no interview token.
  parent: () => <Parent />,
};

export function pageFor(search: string, preview: boolean): ReactElement {
  return pages[pickRoute(search, preview)]();
}
