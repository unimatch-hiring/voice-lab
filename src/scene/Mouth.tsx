import { useEffect, useRef, type CSSProperties } from "react";
import { FRAME_KEYS, MOUTH_SPRITES, spriteOf } from "../lib/mouthFrames";
import { frameOf, step, INITIAL, type MouthState } from "../lib/mouthFrame";
import { mouthLevel } from "../lib/mouthLevel";
import { shapeOf } from "../lib/mouthShape";
import { SpeechMotion } from "../lib/speechMotion";
import { CharacterLighting } from "./CharacterLighting";
import { CharacterEyes } from "./CharacterEyes";
import type { CharacterMotion, CharacterState } from "./characterModel";

/**
 * The character articulating the reply, driven by the sound actually leaving the
 * speaker. Which frame and when: `mouthFrame.ts`. Which sprites exist and in what
 * order they open: `mouthFrames.ts`.
 */

/** The spectrum of the audio playing right now, or null when nothing is. */
export type MouthSource = () => Uint8Array | null;

interface MouthProps {
  source: MouthSource;
  motion?: CharacterMotion;
  pose?: CharacterState | "ready" | "connecting" | "error" | "ended";
}

const texture = {
  "--rest": `url(${import.meta.env.BASE_URL}${MOUTH_SPRITES.rest})`,
} as CSSProperties;

export function Mouth({ source, pose, motion }: MouthProps) {
  const lights = useRef<SVGSVGElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const frames = useRef(new Map<string, HTMLImageElement>());

  // The callback lives in a ref and the loop starts once. Depending on the prop
  // instead cost us the worst-looking defect in the product: App passes a fresh
  // arrow every render, so any state change during a reply — a finished turn
  // reporting its metrics — tore the loop down mid-motion and started a new one
  // that had no record of which frames were lit, leaving the raccoon frozen with
  // its mouth open until the page was reloaded.
  const read = useRef<MouthSource>(source);
  read.current = source;

  useEffect(() => {
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let input = 0;
    let lightLevels = "";
    function light(voice: number, reply: number) {
      const levels = voice.toFixed(2) + ":" + reply.toFixed(2);
      if (levels === lightLevels) return;
      lightLevels = levels;
      lights.current!.style.setProperty("--voice", voice.toFixed(2));
      lights.current!.style.setProperty("--reply", reply.toFixed(2));
    }
    let raf = 0;
    let state: MouthState = INITIAL;
    let speech: SpeechMotion | undefined;
    let shown = "";
    let last = performance.now();

    const show = (key: string) => {
      if (key === shown) return;
      frames.current.get(shown)?.style.setProperty("opacity", "0");
      frames.current.get(key)?.style.setProperty("opacity", "1");
      shown = key;
    };

    const tick = () => {
      raf = requestAnimationFrame(tick);
      const now = performance.now();
      // Clamped: a backgrounded tab resumes with a gap of seconds, and feeding
      // that in as one step would close the mouth and snap it back.
      const dt = Math.min(100, now - last);
      last = now;

      if (document.hidden) return;
      const cut = motion?.handoff === "cut";
      const spectrum = cut ? null : read.current();
      const level = spectrum ? mouthLevel(spectrum) : null;
      state = cut ? INITIAL : step(state, level, spectrum ? shapeOf(spectrum) : state.shape, dt);
      if (level !== null && !reduced?.matches) {
        speech ??= new SpeechMotion();
        speech.step(level, dt);
      } else if (speech && motion?.handoff === "ease" && !reduced?.matches) {
        // Ease back to eye contact without finishing a beat after the audio.
        const decay = Math.exp(-dt / 105);
        speech.tilt *= decay;
        speech.beat *= decay;
        speech.energy *= decay;
        if (speech.energy + Math.abs(speech.tilt) + speech.beat < 0.01) speech = undefined;
      } else speech = undefined;

      input += ((motion?.input ?? 0) - input) * (1 - Math.exp(-dt / 140));
      light(reduced?.matches ? 0 : input, speech?.energy ?? 0);

      let dip = 0;
      if (motion?.nodAt !== undefined) {
        const phase = (now - motion.nodAt) / 460;
        if (phase >= 1 || reduced?.matches) motion.nodAt = undefined;
        else dip = Math.sin(Math.PI * phase) ** 2;
      }
      const expression = reduced?.matches ? "neutral" : motion?.expression ?? "neutral";
      if (head.current!.dataset.expression !== expression) head.current!.dataset.expression = expression;
      const style = head.current!.style;
      if (speech || dip) {
        const emphasis = expression === "explaining" ? 0.45 : 1;
        const beat = (speech?.beat ?? 0) * emphasis;
        const tilt = (speech?.tilt ?? 0) * emphasis;
        style.transform = `translateY(${(dip * 1.4 - beat * 0.72).toFixed(3)}%) rotate(${(tilt * 0.8).toFixed(3)}deg) scaleY(${1 - dip * 0.015})`;
        style.setProperty("--brow-lift", `${(-beat * 0.48).toFixed(3)}%`);
      } else if (style.transform) {
        style.transform = "";
        style.removeProperty("--brow-lift");
      }
      show(frameOf(state));
    };

    // A hidden tab stops rAF, so the loop freezes on whatever frame was up. Coming
    // back to a raccoon holding a vowel it finished saying a minute ago is the same
    // defect as any other stuck mouth, so leaving is treated as the sound stopping.
    const onHidden = () => {
      if (document.visibilityState !== "hidden") return;
      speech = undefined;
      input = 0;
      light(0, 0);
      head.current!.dataset.expression = "neutral";
      head.current!.style.transform = "";
      head.current!.style.removeProperty("--brow-lift");
      state = { ...INITIAL, shape: state.shape };
      show(frameOf(state));
      last = performance.now();
    };
    document.addEventListener("visibilitychange", onHidden);

    show(frameOf(INITIAL));
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, []);

  // VAD changes the visible cue. Screen readers hear one continuous listening phase.
  const status = pose === "attentive" ? "listening" : pose === "error" ? "Connection failed"
    : pose === "ended" ? "Conversation ended" : pose ?? "playback";
  return (
    <figure className="mouth-frame" data-state={pose}>
      <figcaption>
        <span aria-hidden="true">{pose === "attentive" ? "I hear you" : status}</span>
        <span className="sr-only" role={pose && pose !== "ready" ? "status" : undefined}>{status}</span>
      </figcaption>
      <div className="mouth-stack" aria-hidden="true">
        <div className="character-pose">
          <div className="character-body" style={texture}>
            <div className="character-armor" aria-hidden="true" />
            <div ref={head} className="character-head" aria-hidden="true">
              {FRAME_KEYS.map((k) => (
                <img
                  key={k}
                  ref={(el) => {
                    if (el) frames.current.set(k, el);
                    else frames.current.delete(k);
                  }}
                  src={`${import.meta.env.BASE_URL}${spriteOf(k)}`}
                  alt=""
                  draggable={false}
                  // Opacity is only ever 0 or 1. A partial value would composite one
                  // mouth over another, which is where the ghosting came from.
                  style={{ opacity: 0 }}
                />
              ))}
              <div className="character-ears" aria-hidden="true" />
              <div className="character-brows" aria-hidden="true" />
              <CharacterEyes />
            </div>
            <CharacterLighting ref={lights} />
          </div>
        </div>
      </div>
    </figure>
  );
}
