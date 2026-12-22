import type { EventBus } from "../lib/events";
import { mouthLevel } from "../lib/mouthLevel";
import { shapeOf } from "../lib/mouthShape";
import { Actor } from "./actor";
import { loadModel } from "./model";
import { MoodReader, type Mood, type Status } from "./mood";
import { Pace, QUALITIES, WINDOW_QUALITIES } from "./pace";
import { createRenderer } from "./renderer";
import { Spring } from "./rig/spring";
import type { Reports } from "./show";
import type { TrickName } from "./tricks";

export interface StageInputs {
  /** Spectrum of the reply playing right now, or null. The only reader of it on the page. */
  source: () => Uint8Array | null;
  status: () => Status;
  bus: EventBus;
  /** Told what becomes of the tricks. */
  reports?: Reports;
  /** The canvas is the whole window: keep all of him in it, and spend pixels to match. */
  wholeWindow?: boolean;
  /** Pixels at the bottom of the canvas that lie under the page's controls; his feet stay above. */
  covered?: () => number;
}

export interface Stage {
  readonly mood: Mood;
  readonly fps: number;
  /** What he is performing right now. */
  readonly trick: TrickName | null;
  play(trick: TrickName): void;
  stop(): void;
  dispose(): void;
}

/** The longest step the body takes at once: a stutter must not turn into a lurch. */
const LONGEST_STEP_S = 0.05;

/**
 * Loads the model and runs the character on the canvas until disposed. Rejects when it
 * cannot start; calls `onStop` once if it has to give up later.
 */
export async function openStage(
  canvas: HTMLCanvasElement,
  { source, status, bus, reports, wholeWindow = false, covered = () => 0 }: StageInputs,
  signal: AbortSignal,
  onStop: (reason: string) => void,
): Promise<Stage> {
  const model = await loadModel(signal);
  signal.throwIfAborted();
  const renderer = createRenderer(canvas, model);
  for (const picture of [model.fur, model.suit, model.bump, model.gloss]) picture.close();

  const moods = new MoodReader(bus);
  const actor = new Actor(Math.random, wholeWindow, reports);
  const pace = new Pace(matchMedia("(pointer: coarse)").matches ? 1 : 0, wholeWindow ? WINDOW_QUALITIES : QUALITIES);
  const share = () => Math.min(covered() / Math.max(canvas.clientHeight, 32), 0.5);
  const room = new Spring(share(), 5, 1);
  let mood: Mood = "resting";
  let frame = 0;
  let last = performance.now();
  let visible = true;
  let closed = false;

  const fit = () => {
    const { hair, density, pixels } = pace.quality;
    const [width, height] = [Math.max(canvas.clientWidth, 32), Math.max(canvas.clientHeight, 32)];
    const scale = Math.min(devicePixelRatio || 1, density, Math.sqrt(pixels / (width * height)));
    renderer.setDetail(hair);
    renderer.resize(Math.round(width * scale), Math.round(height * scale));
  };

  const dispose = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(frame);
    moods.release();
    sizes.disconnect();
    sight.disconnect();
    canvas.removeEventListener("webglcontextlost", onLost);
    renderer.dispose();
  };
  const stop = (reason: string) => {
    if (closed) return;
    dispose();
    onStop(reason);
  };
  const onLost = () => stop("the browser took the WebGL context away");

  const show = (seconds: number, now: number) => {
    mood = moods.at(now, status());
    const spectrum = source();
    const scene = actor.update(seconds, {
      mood,
      interruptions: moods.interruptions,
      voice: spectrum && mouthLevel(spectrum),
      shape: spectrum ? shapeOf(spectrum) : "MBP",
      heard: moods.heard,
    });
    const under = room.to(share(), seconds);
    if (visible) renderer.draw({ ...scene, covered: under });
  };

  const tick = () => {
    if (closed) return;
    frame = requestAnimationFrame(tick);
    const now = performance.now();
    const passed = now - last;
    last = now;
    const verdict = visible ? pace.frame(passed) : "keep";
    if (verdict === "stop") return stop("too slow on this device");
    if (verdict === "lower") fit();
    try {
      show(Math.min(passed / 1000, LONGEST_STEP_S), now);
    } catch (e) {
      stop(e instanceof Error ? e.message : String(e));
    }
  };

  // Resizing clears the canvas, so the frame that follows has to be drawn at once.
  const sizes = new ResizeObserver(() => {
    if (closed) return;
    fit();
    show(0, performance.now());
  });
  const sight = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
  });

  canvas.addEventListener("webglcontextlost", onLost);
  fit();
  show(0, last);
  sizes.observe(canvas);
  sight.observe(canvas);
  frame = requestAnimationFrame(tick);

  return {
    get mood() {
      return mood;
    },
    get fps() {
      return pace.fps;
    },
    get trick() {
      return actor.trick;
    },
    play: (trick) => actor.play(trick),
    stop: () => actor.stop(),
    dispose,
  };
}
