const DEFAULT_URL = "http://127.0.0.1:8791";
/** The safety server accepts these pages only; see CORS_ALLOWED_ORIGINS in server/config.js. */
const LOCAL_PAGES = ["http://localhost:5173", "http://127.0.0.1:5173"];

/** Where the safety server is, or "" on the public site: it has no server, so nothing is sent. */
export function safetyUrl(origin = location.origin): string {
  return LOCAL_PAGES.includes(origin) ? DEFAULT_URL : "";
}
