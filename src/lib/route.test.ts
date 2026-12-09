import { describe, expect, it } from "vitest";
import { childFromSearch, pickRoute } from "./route";

describe("pickRoute", () => {
  it("opens the admin page on the main site", () => {
    expect(pickRoute("?admin", false)).toBe("admin");
  });

  it("keeps a preview build away from the admin page", () => {
    expect(pickRoute("?admin", true)).toBe("admin-unavailable");
  });

  it("still serves the instrument in a preview build", () => {
    expect(pickRoute("", true)).toBe("app");
  });

  it("opens the bench", () => {
    expect(pickRoute("?bench", false)).toBe("bench");
  });
});

describe("the parent page", () => {
  it("opens on the main site and in a preview build alike", () => {
    expect(pickRoute("?parent", false)).toBe("parent");
    expect(pickRoute("?parent&child=mia", true)).toBe("parent");
  });
});

describe("childFromSearch", () => {
  it("reads the child from the address, trimmed", () => {
    expect(childFromSearch("?parent&child=%20mia%20")).toBe("mia");
  });

  it("falls back to the default child when none or a blank one is given", () => {
    expect(childFromSearch("")).toBe("default");
    expect(childFromSearch("?child=%20")).toBe("default");
  });
});
