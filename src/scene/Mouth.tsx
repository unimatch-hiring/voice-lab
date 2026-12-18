import { useEffect, useRef } from "react";
import { FRAME_KEYS, spriteOf } from "../lib/mouthFrames";
import { frameOf, step, INITIAL, type MouthState } from "../lib/mouthFrame";
import { mouthLevel } from "../lib/mouthLevel";
import { shapeOf } from "../lib/mouthShape";
import { CharacterLighting } from "./CharacterLighting";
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

export function Mouth({ source, pose, motion }: MouthProps) {
  const meter = useRef<SVGCircleElement>(null);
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
    let raf = 0;
    let state: MouthState = INITIAL;
    let closingMs = 0;
    let input = 0;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    function updateMeter(target: number, dt: number) {
      if (!meter.current || target === input) return;
      // Quick attack and slower release keep short pauses readable.
      const ease = 1 - Math.exp(-dt / (target > input ? 75 : 190));
      input = reduced?.matches || Math.abs(target - input) < 0.005
        ? target : input + (target - input) * ease;
      meter.current.style.strokeDashoffset = (1 - input).toFixed(3);
    }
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
      updateMeter(motion?.input ?? 0, dt);
      if (motion?.handoff === "cut") {
        // Ignore stale playback immediately. Step through opaque sprites over
        // 80 ms, even when the last sound held the jaw wide open.
        closingMs += dt;
        show(frameOf({ ...state, rung: Math.ceil(state.rung * Math.max(0, 1 - closingMs / 80)) }));
        if (closingMs >= 80) state = INITIAL;
        return;
      }
      closingMs = 0;
      const spectrum = read.current();
      state = spectrum
        ? step(state, mouthLevel(spectrum), shapeOf(spectrum), dt)
        : step(state, null, state.shape, dt);
      show(frameOf(state));
    };

    // A hidden tab stops rAF, so the loop freezes on whatever frame was up. Coming
    // back to a raccoon holding a vowel it finished saying a minute ago is the same
    // defect as any other stuck mouth, so leaving is treated as the sound stopping.
    const onHidden = () => {
      if (document.visibilityState !== "hidden") return;
      closingMs = 0;
      input = 0;
      meter.current?.style.removeProperty("stroke-dashoffset");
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

  // VAD changes the ring, while the accessible label stays stable between words.
  const listening = pose === "attentive" || pose === "listening";
  const status = listening ? "Listening" : pose === "error" ? "Connection failed"
    : pose === "ended" ? "Conversation ended" : pose ? pose[0].toUpperCase() + pose.slice(1) : "Playback";
  return (
    <figure className="mouth-frame" data-state={pose}>
      <figcaption>
        <svg className="voice-ring" width="24" height="24" viewBox="0 0 24 24"
          aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="12" r="10" opacity={listening ? 0.32 : 0.65} />
          <circle ref={meter} cx="12" cy="12" r="10" pathLength="1" strokeDasharray="1"
            strokeDashoffset="1" transform="rotate(-90 12 12)" opacity={listening ? 1 : 0} />
          {listening ? (
            <g strokeWidth="1.4" strokeLinecap="round">
              <rect x="10" y="6" width="4" height="8" rx="2" />
              <path d="M8 12a4 4 0 0 0 8 0 M12 16v2" />
            </g>
          ) : <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />}
        </svg>
        <span role={pose && pose !== "ready" ? "status" : undefined}>{status}</span>
      </figcaption>
      <div className="mouth-stack" aria-hidden="true">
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
        {pose && <CharacterLighting />}
      </div>
    </figure>
  );
}
