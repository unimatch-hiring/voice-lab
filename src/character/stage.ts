import type { EventBus } from "../lib/events";
import { mouthLevel } from "../lib/mouthLevel";
import { shapeOf } from "../lib/mouthShape";
import { loadModel } from "./model";
import { MoodReader, type Mood, type Status } from "./mood";
import { Pace } from "./pace";
import { Performer } from "./performer";
import { createRenderer } from "./renderer";

export interface StageInputs {
  /** Spectrum of the reply playing right now, or null. The only reader of it on the page. */
  source: () => Uint8Array | null;
  status: () => Status;
  bus: EventBus;
}

export interface Stage {
  readonly mood: Mood;
  readonly fps: number;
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
  { source, status, bus }: StageInputs,
  signal: AbortSignal,
  onStop: (reason: string) => void,
): Promise<Stage> {
  const model = await loadModel(signal);
  signal.throwIfAborted();
  const renderer = createRenderer(canvas, model);
  model.fur.close();
  model.suit.close();

  const moods = new MoodReader(bus);
  const performer = new Performer();
  const pace = new Pace(matchMedia("(pointer: coarse)").matches ? 1 : 0);
  let mood: Mood = "resting";
  let frame = 0;
  let last = performance.now();
  let visible = true;
  let closed = false;

  const fit = () => {
    renderer.setDetail(pace.quality.hair);
    const density = Math.min(devicePixelRatio || 1, pace.quality.density);
    renderer.resize(Math.max(64, Math.round(canvas.clientWidth * density)));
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
    const pose = performer.update(seconds, {
      mood,
      interruptions: moods.interruptions,
      voice: spectrum && mouthLevel(spectrum),
      shape: spectrum ? shapeOf(spectrum) : "MBP",
      heard: moods.heard,
    });
    if (visible) renderer.draw(pose);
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
    dispose,
  };
}
