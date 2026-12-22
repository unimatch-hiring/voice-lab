import { useEffect, useRef, useState } from "react";
import type { EventBus } from "../lib/events";
import { MOUTH_SPRITES } from "../lib/mouthFrames";
import { Mouth, type MouthSource } from "../scene/Mouth";
import type { Status } from "./mood";
import type { Stage } from "./stage";
import "./character.css";

/** Past this the visitor gets the portrait: a talking picture now beats a better one later. */
export const LOAD_LIMIT_MS = 8000;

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
 */
export function Character({
  source,
  bus,
  status,
  onStage,
}: {
  source: MouthSource;
  bus: EventBus;
  status: Status;
  /** For the bench: the running stage, or why there is none. */
  onStage?: (stage: Stage | null, reason?: string) => void;
}) {
  const [look, setLook] = useState<Look>(() => (canPerform() ? "loading" : "portrait"));
  const canvas = useRef<HTMLCanvasElement>(null);
  // Refs, so that a render of the page never restarts the performance (see `Mouth`).
  const inputs = useRef({ source, status, onStage });
  inputs.current = { source, status, onStage };

  useEffect(() => {
    if (!canPerform() || !canvas.current) return;
    const loading = new AbortController();
    let stage: Stage | null = null;

    const giveUp = (reason: string) => {
      if (loading.signal.aborted) return;
      loading.abort();
      clearTimeout(limit);
      stage?.dispose();
      stage = null;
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
          { bus, source: () => inputs.current.source(), status: () => inputs.current.status },
          loading.signal,
          giveUp,
        ),
      )
      .then((opened) => {
        if (loading.signal.aborted) return opened.dispose();
        clearTimeout(limit);
        stage = opened;
        setLook("live");
        inputs.current.onStage?.(opened);
      })
      .catch((e: unknown) => giveUp(e instanceof Error ? e.message : String(e)));

    return () => {
      loading.abort();
      clearTimeout(limit);
      motion.removeEventListener("change", onMotion);
      stage?.dispose();
    };
  }, [bus]);

  if (look === "portrait") return <Mouth source={source} />;

  return (
    <figure className="mouth-frame">
      <figcaption>playback</figcaption>
      <div className="mouth-stack character" data-look={look} role="img" aria-label="Response articulation">
        <img src={`${import.meta.env.BASE_URL}${MOUTH_SPRITES.rest}`} alt="" draggable={false} />
        <canvas ref={canvas} />
      </div>
    </figure>
  );
}
