import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { PipelineEvent } from "../lib/types";

const api = {
  linkInfo: vi.fn(),
  createSession: vi.fn(),
  instructions: vi.fn(),
  postMessage: vi.fn(),
  conversation: vi.fn(),
  forget: vi.fn(),
};
let appProps: { systemPrompt?: string; onEvent?: (e: PipelineEvent) => void } = {};

vi.mock("./kidApi", async (orig) => ({
  ...(await orig<typeof import("./kidApi")>()),
  createKidApi: () => api,
}));
vi.mock("../App", () => ({
  App: (p: typeof appProps) => {
    appProps = p;
    return <div data-testid="app" />;
  },
}));

import { KidPage } from "./KidPage";
import { DeviceChangedError, KidApiError } from "./kidApi";

const view = (topics: string[]) => ({
  conversation: {
    id: "c",
    nodes: [],
    branches: [],
    topics: topics.map((title, i) => ({ topic: `key-${title}`, title, lastSeenAt: 100 - i })),
  },
});

beforeEach(() => {
  sessionStorage.clear();
  window.history.pushState({}, "", "/?kid=LINK");
  Object.values(api).forEach((f) => f.mockReset());
  api.linkInfo.mockResolvedValue({ kidName: "Mia", hasPassword: true });
  api.createSession.mockResolvedValue({ sessionToken: "T1", kid: { name: "Mia", age: 8 } });
  api.instructions.mockResolvedValue({ instructions: "Be kind" });
  api.conversation.mockResolvedValue(view(["dogs"]));
  api.postMessage.mockResolvedValue({});
});
afterEach(cleanup);

async function signIn() {
  fireEvent.change(await screen.findByLabelText(/password/i), { target: { value: "pw" } });
  fireEvent.click(screen.getByRole("button", { name: /talk/i }));
}

test("password form signs in, stores the token and renders App with the instructions", async () => {
  render(<KidPage />);
  await signIn();
  await screen.findByTestId("app");
  expect(api.createSession).toHaveBeenCalledWith("LINK", "pw");
  expect(sessionStorage.getItem("kids.session.LINK")).toBe("T1");
  expect(appProps.systemPrompt).toBe("Be kind");
  expect(await screen.findByText("dogs")).toBeTruthy();
});

test("an unknown link shows a friendly message", async () => {
  api.linkInfo.mockRejectedValue(new KidApiError("not-found", 404));
  render(<KidPage />);
  expect(await screen.findByText(/link does not work/i)).toBeTruthy();
});

test("a stored session skips the password form", async () => {
  sessionStorage.setItem("kids.session.LINK", "OLD");
  render(<KidPage />);
  await screen.findByTestId("app");
  expect(api.createSession).not.toHaveBeenCalled();
});

test("device-changed clears the stored session and asks for the password again", async () => {
  sessionStorage.setItem("kids.session.LINK", "OLD");
  api.instructions.mockRejectedValue(new DeviceChangedError());
  render(<KidPage />);
  await screen.findByLabelText(/password/i);
  expect(sessionStorage.getItem("kids.session.LINK")).toBeNull();
  expect(screen.getByRole("alert").textContent).toMatch(/different device/i);
});

test("device-changed while capturing also re-prompts", async () => {
  render(<KidPage />);
  await signIn();
  await screen.findByTestId("app");
  api.postMessage.mockRejectedValue(new DeviceChangedError());
  appProps.onEvent!({ type: "stt-result", result: { text: "hi", words: [] } });
  await screen.findByLabelText(/password/i);
  expect(sessionStorage.getItem("kids.session.LINK")).toBeNull();
});

test("the topic list forgets a topic with one tap and shows the returned view", async () => {
  render(<KidPage />);
  await signIn();
  await screen.findByText("dogs");
  api.forget.mockResolvedValue(view([]));
  fireEvent.click(screen.getByRole("button", { name: "Forget dogs" }));
  await waitFor(() => expect(api.forget).toHaveBeenCalledWith({ type: "topic", topic: "key-dogs" }));
  await screen.findByText(/nothing yet/i);
});

test("captured messages refresh the panel after a debounce", async () => {
  render(<KidPage />);
  await signIn();
  await screen.findByText("dogs");
  api.conversation.mockResolvedValue(view(["dogs", "cats"]));
  appProps.onEvent!({ type: "stt-result", result: { text: "cats", words: [] } });
  expect(await screen.findByText("cats", {}, { timeout: 3000 })).toBeTruthy();
});
