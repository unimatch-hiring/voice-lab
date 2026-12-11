import { createRoot } from "react-dom/client";
import { pageFor } from "./pages";

// Set by the preview workflows. A convenience only: a pull request can rewrite this file,
// so what keeps previews away from the admin session is that they are served elsewhere.
const preview = import.meta.env.VITE_PREVIEW === "1";

createRoot(document.getElementById("root")!).render(pageFor(location.search, preview));
