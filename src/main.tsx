import { createRoot } from "react-dom/client";
import { App } from "./App";
import { Admin } from "./Admin";
import { LipSyncBench } from "./bench/LipSyncBench";
import { GuardianPage } from "./guardian/GuardianPage";
import { KidPage } from "./kids/KidPage";
import { QuickLinks } from "./QuickLinks";
import { pickRoute } from "./lib/route";

// Set by the preview workflows. A convenience only: a pull request can rewrite this file,
// so what keeps previews away from the admin session is that they are served elsewhere.
const preview = import.meta.env.VITE_PREVIEW === "1";

const pages = {
  app: () => (
    <>
      <QuickLinks />
      <App />
    </>
  ),
  admin: () => <Admin />,
  "admin-unavailable": () => <p>The admin page is not available in a preview.</p>,
  bench: () => <LipSyncBench />,
  guardian: () => <GuardianPage />,
  kid: () => <KidPage />,
};

createRoot(document.getElementById("root")!).render(pages[pickRoute(location.search, preview)]());
