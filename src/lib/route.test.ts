import { describe, expect, it } from "vitest";
import { pickRoute } from "./route";

describe("pickRoute", () => {
  it("opens the admin page on the main site", () => {
    expect(pickRoute("?admin", false)).toBe("admin");
  });

  it("keeps a preview build away from the admin page", () => {
    expect(pickRoute("?admin", true)).toBe("admin-unavailable");
  });

  it("opens the parent page", () => {
    expect(pickRoute("?parent", false)).toBe("parent");
  });

  it("still serves the instrument in a preview build", () => {
    expect(pickRoute("", true)).toBe("app");
  });

  it("opens the whole-window stage, in a preview too, and its bench", () => {
    expect(pickRoute("?stage", false)).toBe("stage");
    expect(pickRoute("?stage", true)).toBe("stage");
    expect(pickRoute("?stage&bench", false)).toBe("stage-bench");
  });

  it("opens the bench", () => {
    expect(pickRoute("?bench", false)).toBe("bench");
  });
});
