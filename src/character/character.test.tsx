import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { EventBus } from "../lib/events";
import { Character, LOAD_LIMIT_MS } from "./Character";
import { Show } from "./show";
import { openStage, type Stage } from "./stage";
import { TrickCards } from "./TrickCards";
import { TRICK_NAMES, TRICKS } from "./tricks";

vi.mock("./stage", () => ({ openStage: vi.fn() }));
const opening = vi.mocked(openStage);

let calm = false;
let motionChanged: (() => void) | undefined;

beforeEach(() => {
  calm = false;
  opening.mockReset();
  vi.stubGlobal("WebGL2RenderingContext", class {});
  vi.stubGlobal("DecompressionStream", class {});
  vi.stubGlobal("ResizeObserver", class {});
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return calm;
    },
    addEventListener: (_: string, fn: () => void) => (motionChanged = fn),
    removeEventListener: () => undefined,
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const stage = (): Stage => ({ mood: "resting", fps: 60, trick: null, play: vi.fn(), stop: vi.fn(), dispose: vi.fn() });
const show = (onStage = vi.fn()) => {
  const view = render(<Character source={() => null} bus={new EventBus()} status="off" show={new Show()} onStage={onStage} />);
  return { ...view, onStage };
};
/** The portrait is the stack of mouth frames; the 3D box has a canvas instead. */
const isPortrait = (box: HTMLElement) =>
  box.querySelector("canvas") === null && box.querySelectorAll(".mouth-stack img").length > 10;

test("where 3D runs the canvas takes over from the still frame", async () => {
  opening.mockResolvedValue(stage());
  const { container } = show();
  await waitFor(() => expect(container.querySelector("[data-look=live] canvas")).not.toBeNull());
  expect(isPortrait(container)).toBe(false);
});

test("without WebGL2 the portrait is there at once and nothing is loaded", () => {
  vi.stubGlobal("WebGL2RenderingContext", undefined);
  const { container } = show();
  expect(isPortrait(container)).toBe(true);
  expect(opening).not.toHaveBeenCalled();
});

test("reduced motion gets the portrait and loads nothing", () => {
  calm = true;
  const { container } = show();
  expect(isPortrait(container)).toBe(true);
  expect(opening).not.toHaveBeenCalled();
});

test("a failed download or a shader that does not build ends in the portrait", async () => {
  opening.mockRejectedValue(new Error("character asset: 404"));
  const { container, onStage } = show();
  await waitFor(() => expect(isPortrait(container)).toBe(true));
  expect(onStage).toHaveBeenCalledWith(null, "character asset: 404");
});

test("a download that hangs ends in the portrait, and a late one is thrown away", async () => {
  vi.useFakeTimers();
  let finish = (_: Stage) => {};
  opening.mockReturnValue(new Promise((done) => (finish = done)));
  const { container } = show();
  await act(() => vi.advanceTimersByTimeAsync(LOAD_LIMIT_MS + 1));
  expect(isPortrait(container)).toBe(true);

  const late = stage();
  await act(async () => finish(late));
  expect(late.dispose).toHaveBeenCalled();
  expect(isPortrait(container)).toBe(true);
});

test("losing the context or the speed mid-conversation ends in the portrait", async () => {
  const running = stage();
  opening.mockResolvedValue(running);
  const { container } = show();
  await waitFor(() => expect(container.querySelector("[data-look=live]")).not.toBeNull());
  const giveUp = opening.mock.calls[0][3];
  act(() => giveUp("the browser took the WebGL context away"));
  expect(isPortrait(container)).toBe(true);
});

test("turning reduced motion on during a visit stops the 3D", async () => {
  const running = stage();
  opening.mockResolvedValue(running);
  const { container } = show();
  await waitFor(() => expect(container.querySelector("[data-look=live]")).not.toBeNull());
  calm = true;
  act(() => motionChanged?.());
  expect(running.dispose).toHaveBeenCalled();
  expect(isPortrait(container)).toBe(true);
});

test("a render of the page does not restart the character", async () => {
  opening.mockResolvedValue(stage());
  const bus = new EventBus();
  const tricks = new Show();
  const { container, rerender } = render(<Character source={() => null} bus={bus} status="off" show={tricks} />);
  await waitFor(() => expect(container.querySelector("[data-look=live]")).not.toBeNull());
  rerender(<Character source={() => new Uint8Array(4)} bus={bus} status="live" show={tricks} />);
  expect(opening).toHaveBeenCalledTimes(1);
  // …and still reads the newest props.
  expect(opening.mock.calls[0][1].status()).toBe("live");
  expect(opening.mock.calls[0][1].source()).toHaveLength(4);
});

test("leaving the page releases the context", async () => {
  const running = stage();
  opening.mockResolvedValue(running);
  const { container, unmount } = show();
  await waitFor(() => expect(container.querySelector("[data-look=live]")).not.toBeNull());
  unmount();
  expect(running.dispose).toHaveBeenCalled();
});

const card = (name: string) => screen.getByRole("button", { name }) as HTMLButtonElement;

function withCards() {
  const tricks = new Show(() => 0);
  const view = render(
    <>
      <Character source={() => null} bus={new EventBus()} status="off" show={tricks} />
      <TrickCards show={tricks} />
    </>,
  );
  return { ...view, tricks };
}

test("there is a card for every trick he knows and one more, dead until he is there", async () => {
  opening.mockResolvedValue(stage());
  withCards();
  expect(screen.getAllByRole("button")).toHaveLength(TRICK_NAMES.length + 1);
  expect(card("Dance").disabled).toBe(true);
  await waitFor(() => expect(card("Dance").disabled).toBe(false));
});

test("a card starts its trick, shows that it is on, and pressed again ends it", async () => {
  const running = stage();
  opening.mockResolvedValue(running);
  const { tricks } = withCards();
  await waitFor(() => expect(card("Backflip").disabled).toBe(false));
  fireEvent.click(card("Backflip"));
  expect(running.play).toHaveBeenCalledExactlyOnceWith("backflip");
  act(() => tricks.began("backflip"));
  expect(card("Backflip").getAttribute("aria-pressed")).toBe("true");
  expect(card("Dance").getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(card("Backflip"));
  expect(running.stop).toHaveBeenCalledTimes(1);
  act(() => tricks.ended("backflip", "interrupted"));
  expect(card("Backflip").getAttribute("aria-pressed")).toBe("false");
});

test("the random card lights the trick he chose", async () => {
  const running = stage();
  opening.mockResolvedValue(running);
  withCards();
  await waitFor(() => expect(card("Random").disabled).toBe(false));
  fireEvent.click(card("Random"));
  expect(running.play).toHaveBeenCalledWith(TRICK_NAMES[0]);
  expect(card(TRICKS[TRICK_NAMES[0]].label).getAttribute("aria-pressed")).toBe("true");
});

test("with reduced motion a trick is a calm nod of the portrait, and nothing is loaded", () => {
  calm = true;
  const nod = { cancel: vi.fn(), onfinish: null as (() => void) | null };
  const animate = vi.fn(() => nod);
  Element.prototype.animate = animate as never;
  const { container, tricks } = withCards();
  fireEvent.click(card("Backflip"));
  expect(animate).toHaveBeenCalledTimes(1);
  expect(animate.mock.contexts[0]).toBe(container.querySelector(".character-portrait"));
  expect(tricks.read().playing).toBe("backflip");
  act(() => nod.onfinish?.());
  expect(tricks.read()).toMatchObject({ playing: null, last: { trick: "backflip", outcome: "finished" } });
  expect(opening).not.toHaveBeenCalled();
  Reflect.deleteProperty(Element.prototype, "animate");
});
