import "./scene/tokens.css";
import "./quick-links.css";

export function QuickLinks() {
  const base = location.pathname;
  return (
    <nav className="quick-links" aria-label="Talk to Kids">
      <strong>Talk to Kids</strong>
      <a href={`${base}?guardian`}>Parent login</a>
      <a href={`${base}?guardian&signup`}>Create parent account</a>
      <a href={`${base}?guardian&quick`}>Quick login: test / test</a>
      <a href={`${base}?guardian&quick`}>Add a child</a>
      <a href={`${base}?kid=test`}>Test kid (password: test)</a>
      <small>Test accounts need the local kids server (npm run server).</small>
    </nav>
  );
}
