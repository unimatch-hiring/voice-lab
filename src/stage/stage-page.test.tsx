import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { SessionDeps } from "../lib/pipeline/session";
import { StagePage } from "./StagePage";
import { IDLE_MS } from "./screen";

let saved = "";
const saveToken = vi.fn(async (token: string) => void (saved = token));
vi.mock("../lib/tokenStore", () => ({ loadToken: async () => saved, saveToken: (token: string) => saveToken(token) }));

let deps: SessionDeps;
const start = vi.fn(async () => {});
vi.mock("../lib/pipeline/createSession", () => ({
  createSession: (_: string, given: SessionDeps) => {
    let on = false;
    deps = {
      ...given,
      onEnded: (...why) => {
        on = false;
        given.onEnded(...why);
      },
    };
    return {
      get isRunning() {
        return on;
      },
      mouthSpectrum: () => null,
      start: () => start().then(() => void (on = true)),
      stop: async () => void (on = false),
    };
  },
}));

const lock = { release: vi.fn(async () => {}) };
const request = vi.fn(async () => lock);

beforeEach(() => {
  saved = "";
  start.mockReset().mockResolvedValue();
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(JSON.stringify({ engine: "elevenlabs" })));
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "wakeLock");
});

const button = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

async function talk() {
  saved = "vibe_test";
  const view = render(<StagePage />);
  await waitFor(() => expect(button("Start conversation").disabled).toBe(false));
  fireEvent.click(button("Start conversation"));
  await screen.findByRole("button", { name: "End conversation" });
  return view;
}

test("one field and one press: the key is kept and the conversation starts with it", async () => {
  render(<StagePage />);
  fireEvent.change(await screen.findByLabelText("Access token"), { target: { value: " vibe_test " } });
  fireEvent.click(button("Start conversation"));
  await screen.findByRole("button", { name: "End conversation" });
  expect(saveToken).toHaveBeenCalledExactlyOnceWith("vibe_test");
  expect(start).toHaveBeenCalledTimes(1);
  expect(screen.queryByLabelText("Access token")).toBeNull();
  expect(location.href).not.toContain("vibe_test");
});

test("a kept key is not asked for again", async () => {
  await talk();
  expect(saveToken).not.toHaveBeenCalled();
});

test("why the conversation stopped is said on the stage", async () => {
  await talk();
  act(() => deps.onEnded("error", "This key ran out of voice budget."));
  expect(screen.getByRole("status").textContent).toBe("This key ran out of voice budget.");
  expect(button("Start conversation").disabled).toBe(false);
  fireEvent.click(button("Start conversation"));
  await screen.findByRole("button", { name: "End conversation" });
  act(() => deps.onEnded("agent"));
  expect(screen.getByRole("status").textContent).toMatch(/agent ended/i);
});

test("a rejected key can be replaced on the spot", async () => {
  saved = "vibe_old";
  start.mockRejectedValueOnce(new Error("agent token failed: 401"));
  render(<StagePage />);
  await waitFor(() => expect(button("Start conversation").disabled).toBe(false));
  fireEvent.click(button("Start conversation"));
  await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/paste it again/i));
  fireEvent.click(button("Settings"));
  fireEvent.change(screen.getByLabelText("Access token"), { target: { value: "vibe_new" } });
  fireEvent.click(button("Start conversation"));
  await screen.findByRole("button", { name: "End conversation" });
  expect(saved).toBe("vibe_new");
});

test("in a conversation the controls step aside until something is touched, before it they stay", async () => {
  const { container } = await talk();
  const idle = () => container.querySelector(".stage-page")!.getAttribute("data-idle");
  vi.useFakeTimers();
  fireEvent.pointerMove(window);
  act(() => void vi.advanceTimersByTime(IDLE_MS - 1));
  expect(idle()).toBe("false");
  act(() => void vi.advanceTimersByTime(1));
  expect(idle()).toBe("true");
  fireEvent.pointerDown(window);
  expect(idle()).toBe("false");
  act(() => deps.onEnded("agent"));
  act(() => void vi.advanceTimersByTime(IDLE_MS * 3));
  expect(idle()).toBe("false");
});

test("the finger that brings the controls back presses nothing, the next one does", async () => {
  await talk();
  vi.useFakeTimers();
  fireEvent.pointerMove(window);
  const tap = (type: string) => {
    const target = button("End conversation");
    // As a browser does it: the finger goes down, the page wakes up, and then the click finds the button.
    fireEvent(target, new PointerEvent("pointerdown", { bubbles: true, pointerType: type }));
    fireEvent.click(target);
  };
  act(() => void vi.advanceTimersByTime(IDLE_MS));
  tap("touch");
  await act(async () => {});
  expect(document.querySelector(".stage-page")!.getAttribute("data-idle")).toBe("false");
  expect(button("End conversation")).toBeTruthy();
  tap("touch");
  await act(async () => {});
  expect(button("Start conversation")).toBeTruthy();
});

test.each([["a key", () => fireEvent.keyDown(window, { key: "Enter" })], ["the mouse", () => fireEvent.pointerMove(window)]])(
  "%s wakes the controls and works at once",
  async (_, wake) => {
    await talk();
    vi.useFakeTimers();
    fireEvent.pointerMove(window);
    act(() => void vi.advanceTimersByTime(IDLE_MS));
    wake();
    fireEvent.click(button("End conversation"));
    await act(async () => {});
    expect(button("Start conversation")).toBeTruthy();
  },
);

test("a browser that stores nothing still talks, and says that the key will not be kept", async () => {
  saveToken.mockRejectedValueOnce(new Error("no IndexedDB here"));
  render(<StagePage />);
  fireEvent.change(await screen.findByLabelText("Access token"), { target: { value: "vibe_test" } });
  fireEvent.click(button("Start conversation"));
  await screen.findByRole("button", { name: "End conversation" });
  expect(start).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("status").textContent).toMatch(/does not let the page save the token/i);
});

test("the screen is kept on for the conversation only", async () => {
  await talk();
  expect(request).toHaveBeenCalledExactlyOnceWith("screen");
  await act(async () => {});
  fireEvent.click(button("End conversation"));
  await screen.findByRole("button", { name: "Start conversation" });
  await waitFor(() => expect(lock.release).toHaveBeenCalledTimes(1));
});

test("the page gives the viewport back as it was", () => {
  const meta = document.createElement("meta");
  meta.name = "viewport";
  meta.content = "width=device-width";
  document.head.append(meta);
  const { unmount } = render(<StagePage />);
  expect(meta.content).toBe("width=device-width, viewport-fit=cover");
  unmount();
  expect(meta.content).toBe("width=device-width");
  meta.remove();
});
