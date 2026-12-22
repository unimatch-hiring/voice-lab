import { useEffect, useRef, useState } from "react";
import type { EventBus } from "../lib/events";
import { Mouth, type MouthSource } from "../scene/Mouth";
import type { Status } from "./mood";
import type { Outcome, Show } from "./show";
import type { Stage } from "./stage";
import "./character.css";

/** Past this the visitor gets the portrait: a talking picture now beats a better one later. */
export const LOAD_LIMIT_MS = 8000;

/** The portrait's answer to any trick: a slow bow of the head, calm enough for reduced motion. */
const NOD: Keyframe[] = [
  { transform: "translateY(0)" },
  { transform: "translateY(2.5%)", offset: 0.4 },
  { transform: "translateY(0)" },
];
const NOD_MS = 1800;

export type Look = "loading" | "live" | "portrait";

const calmMotion = () => matchMedia("(prefers-reduced-motion: reduce)");

/** Cheap checks only; whether WebGL really works shows when the stage opens. */
function canPerform(): boolean {
  return (
    typeof WebGL2RenderingContext !== "undefined" &&
    typeof DecompressionStream !== "undefined" &&
    typeof ResizeObserver !== "undefined" &&
    !calmMotion().matches
  );
}

/**
 * The character on the playback stage: 3D where it can run, the portrait everywhere else.
 *
 * The portrait is not a loading state that lingers but a full replacement: reduced motion,
 * no WebGL, a failed or slow download, a lost context and a slow device all end in the same
 * `Mouth` the page has always had.
 *
 * Either way he performs for `show`: that is where a trick is asked for and watched.
 */
export function Character({
  source,
  bus,
  status,
  show,
  onStage,
  wholeWindow = false,
  covered,
}: {
  source: MouthSource;
  bus: EventBus;
  status: Status;
  show: Show;
  /** The running stage, or why there is none. */
  onStage?: (stage: Stage | null, reason?: string) => void;
  /** He has the window to himself: always seen whole, and drawn sharp at that size. */
  wholeWindow?: boolean;
  /** Pixels of the stage's bottom that the page's controls lie over. */
  covered?: () => number;
}) {
  const [look, setLook] = useState<Look>(() => (canPerform() ? "loading" : "portrait"));
  const canvas = useRef<HTMLCanvasElement>(null);
  const portrait = useRef<HTMLDivElement>(null);
  // Refs, so that a render of the page never restarts the performance (see `Mouth`).
  const inputs = useRef({ source, status, onStage, covered });
  inputs.current = { source, status, onStage, covered };

  useEffect(() => {
    if (!canPerform() || !canvas.current) return;
    const loading = new AbortController();
    let live: Stage | null = null;
    let exit = () => {};
    const clear = () => {
      loading.abort();
      clearTimeout(limit);
      exit();
      live?.dispose();
    };

    const giveUp = (reason: string) => {
      if (loading.signal.aborted) return;
      clear();
      setLook("portrait");
      inputs.current.onStage?.(null, reason);
    };
    const limit = setTimeout(() => giveUp("took too long to load"), LOAD_LIMIT_MS);
    const motion = calmMotion();
    const onMotion = () => motion.matches && giveUp("reduced motion");
    motion.addEventListener("change", onMotion);

    const target = canvas.current;
    import("./stage")
      .then(({ openStage }) =>
        openStage(
          target,
          { bus, source: () => inputs.current.source(), status: () => inputs.current.status, reports: show, wholeWindow, covered: () => inputs.current.covered?.() ?? 0 },
          loading.signal,
          giveUp,
        ),
      )
      .then((opened) => {
        if (loading.signal.aborted) return opened.dispose();
        clearTimeout(limit);
        live = opened;
        exit = show.enter(opened);
        setLook("live");
        inputs.current.onStage?.(opened);
      })
      .catch((e: unknown) => giveUp(e instanceof Error ? e.message : String(e)));

    return () => {
      clear();
      motion.removeEventListener("change", onMotion);
    };
  }, [bus, show, wholeWindow]);

  useEffect(() => {
    if (look !== "portrait") return;
    let stop = () => {};
    return show.enter({
      play(trick) {
        stop();
        const nod = portrait.current!.animate(NOD, { duration: NOD_MS, easing: "ease-in-out" });
        const over = (outcome: Outcome) => {
          stop = () => {};
          show.ended(trick, outcome);
        };
        stop = () => {
          nod.onfinish = null;
          nod.cancel();
          over("interrupted");
        };
        nod.onfinish = () => over("finished");
        show.began(trick);
      },
      stop: () => stop(),
    });
  }, [look, show]);

  if (look === "portrait") {
    return (
      <div className="character-portrait" ref={portrait}>
        <Mouth source={source} />
      </div>
    );
  }

  return (
    <figure className="mouth-frame">
      <figcaption>playback</figcaption>
      <div className="character" data-look={look} role="img" aria-label="Response articulation">
        <canvas ref={canvas} />
      </div>
    </figure>
  );
}
