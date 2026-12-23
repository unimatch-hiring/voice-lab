import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev server on :5173. base is the GitHub Pages sub-path — a branch preview lives one
// level deeper, so the path comes from the build rather than being fixed here.
export default defineConfig({
  base: process.env.BASE_PATH ?? "/voice-lab/",
  plugins: [react()],
  // The dev server hands out any file under the repo. The safety server keeps the child's words
  // and the parent's code there, so without this a page could read them past the code.
  // Setting `deny` replaces Vite's own list, so its entries (keys, certificates, git) are repeated.
  server: { fs: { deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/server/data/**"] } },
  // An agent harness can put a worktree — with its own copy of every test — inside the
  // repo. Without this the suite collects those too and reports failures nobody wrote.
  test: {
    environment: "jsdom",
    exclude: ["**/node_modules/**", "**/dist/**", "**/.claude/**"],
  },
});
