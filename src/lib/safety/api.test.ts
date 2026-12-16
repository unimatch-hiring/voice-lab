import { afterEach, expect, test, vi } from "vitest";
import { createSafetyApi } from "./api";

afterEach(() => {
  vi.restoreAllMocks();
});

test("an id is sent as one path segment, so it cannot reach another route", async () => {
  const fetched: string[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    fetched.push(String(input));
    return new Response("{}", { status: 200 });
  });
  const api = createSafetyApi("/safety-api");

  await api.dialog("../false-alarms");
  await api.deleteDialog("../data");
  await api.removeFalseAlarm("../dialogs");

  expect(fetched).toEqual([
    "/safety-api/dialogs/..%2Ffalse-alarms",
    "/safety-api/dialogs/..%2Fdata",
    "/safety-api/false-alarms/..%2Fdialogs",
  ]);
});
