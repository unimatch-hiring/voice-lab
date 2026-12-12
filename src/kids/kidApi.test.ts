import { expect, test, vi } from "vitest";
import { createKidApi, DeviceChangedError, KidApiError } from "./kidApi";

const device = { userAgent: "u", platform: "p", language: "en", timeZone: "z", screen: "1x1", hardwareConcurrency: 1 };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

function make(res: Response | Error) {
  const f = vi.fn(async () => {
    if (res instanceof Error) throw res;
    return res;
  });
  const api = createKidApi({ device, getSession: () => "tok", fetch: f as never, baseUrl: "http://x" });
  return { api, f };
}

test("sends the session token and the device as JSON on every call", async () => {
  const { api, f } = make(json(200, { instructions: "hi" }));
  await api.instructions();
  const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
  expect(url).toBe("http://x/api/kid/instructions");
  const h = init.headers as Record<string, string>;
  expect(h["x-kid-session"]).toBe("tok");
  expect(JSON.parse(h["x-device"])).toEqual(device);
});

test("posts the forget target as the request body", async () => {
  const { api, f } = make(json(200, { conversation: {} }));
  await api.forget({ type: "topic", topic: "storms" });
  const init = (f.mock.calls[0] as unknown as [string, RequestInit])[1];
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body as string)).toEqual({ target: { type: "topic", topic: "storms" } });
});

test("maps 401 device-changed to DeviceChangedError", async () => {
  const { api } = make(json(401, { error: "device-changed" }));
  await expect(api.conversation()).rejects.toBeInstanceOf(DeviceChangedError);
});

test("other failures carry the ApiError code and status", async () => {
  const { api } = make(json(401, { error: "bad-password" }));
  await expect(api.createSession("l", "p")).rejects.toMatchObject({ code: "bad-password", status: 401 });
  const { api: api2 } = make(json(500, "oops"));
  await expect(api2.conversation()).rejects.toBeInstanceOf(KidApiError);
});

test("a network failure is a KidApiError, not a raw TypeError", async () => {
  const { api } = make(new TypeError("fail"));
  await expect(api.conversation()).rejects.toMatchObject({ code: "network" });
});
