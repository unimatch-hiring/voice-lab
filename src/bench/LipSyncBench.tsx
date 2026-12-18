import { useCallback, useEffect, useRef, useState } from "react";
import { Character } from "../scene/Character";
import { EventBus } from "../lib/events";
import { interrupt, listen } from "./behavior";
import { FixturePicker, FIXTURES } from "./FixturePicker";
import { Desmoother, mouthLevel, resampleToSdkLayout } from "../lib/mouthLevel";
import { shapeOf } from "../lib/mouthShape";
import "../scene/tokens.css";
import "./bench.css";

/**
 * A microphone-free bench for the mouth: recorded speech replayed through the same
 * path the live session uses.
 *
 * Lip sync is the one thing here that cannot be judged from an assertion — it
 * either reads as speech or it does not. Before this, checking a change meant
 * holding a conversation and trusting the memory of the last one, which is why
 * every defect arrived as "sometimes". Here the input is a file, so two runs differ
 * only by the code between them.
 *
 * `?bench` — dev only, not linked from the instrument.
 */

interface Fixture {
  text: string;
  audio: string;
}

type Phase = "idle" | "listening" | "thinking" | "starting" | "reply" | "interrupted" | "error";

export function LipSyncBench() {
  const [fixtureId, setFixtureId] = useState(FIXTURES[0].id);
  const [fixture, setFixture] = useState<Fixture | null>(null);
  const [bus] = useState(() => new EventBus());
  const [phase, setPhase] = useState<Phase>("idle");
  const scenario = useRef(false);
  const running = phase !== "idle" && phase !== "error";
  /** Cuts the signal mid-word, the way a dropped connection does. */
  const [killed, setKilled] = useState(false);
  const [readout, setReadout] = useState({ level: 0, shape: "—", frame: "—", rate: 0 });

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const fft = useRef(new Uint8Array(new ArrayBuffer(0)));
  const live = useRef(false);
  // Same conditioning the live session applies, so the readout is the mouth's input.
  const sharpen = useRef(new Desmoother());
  /**
   * The last spectrum the mouth was handed.
   *
   * The readout reads this instead of calling the source again: the conditioning is
   * a filter with state that expects to see every frame exactly once, and a second
   * caller at 10 Hz advanced it out of step with the animation.
   */
  const lastSpectrum = useRef<Uint8Array | null>(null);
  const dead = useRef(false);
  /** Frame changes in the last second, so the articulation rate is a number. */
  const changes = useRef<number[]>([]);
  const frame = useRef("rest");

  useEffect(() => {
    let alive = true;
    setFixture(null);
    fetch(`${import.meta.env.BASE_URL}fixtures/fx-${fixtureId}.json`)
      .then((r) => r.json())
      .then((f: Fixture) => alive && setFixture(f))
      .catch(() => { if (alive) setPhase("error"); });
    return () => {
      alive = false;
    };
  }, [fixtureId]);

  // The same shape the live session hands the mouth: a spectrum, or null when there
  // is nothing playing to measure.
  const source = useCallback((): Uint8Array | null => {
    const node = analyser.current;
    const ctx = audioCtx.current;
    if (!node || !ctx || !live.current || dead.current) {
      lastSpectrum.current = null;
      return null;
    }
    node.getByteFrequencyData(fft.current);
    lastSpectrum.current = sharpen.current.apply(
      resampleToSdkLayout(fft.current, ctx.sampleRate),
    );
    return lastSpectrum.current;
  }, []);

  // Read the DOM rather than instrument the component: what is measured here is
  // exactly what a viewer sees, and the mouth stays unaware it is being watched.
  useEffect(() => {
    const id = setInterval(() => {
      const lit = [...document.querySelectorAll<HTMLImageElement>(".mouth-stack img")].find(
        (el) => Number(el.style.opacity) > 0,
      );
      const name = lit?.getAttribute("src")?.split("/").pop()?.replace(".png", "");
      const now = performance.now();
      if (name && name !== frame.current) {
        frame.current = name;
        changes.current.push(now);
      }
      changes.current = changes.current.filter((t) => now - t < 1000);
    }, 16);
    return () => clearInterval(id);
  }, []);

  // A readout at 10 Hz. Sampling per frame would be a React render per frame, which
  // is the one thing the scene may not do.
  useEffect(() => {
    const id = setInterval(() => {
      const spectrum = lastSpectrum.current;
      setReadout({
        level: spectrum ? mouthLevel(spectrum) : 0,
        shape: spectrum ? shapeOf(spectrum) : "—",
        frame: frame.current,
        rate: changes.current.length,
      });
    }, 100);
    return () => clearInterval(id);
  }, []);

  // Unlock Web Audio on the click, even if the scenario plays the file later.
  const start = (full: boolean) => {
    if (!audioCtx.current) {
      const ctx = new AudioContext();
      const node = ctx.createAnalyser();
      // Matching the SDK's own analyser, so the numbers here are the numbers there.
      node.fftSize = 2048;
      node.smoothingTimeConstant = 0.8;
      ctx.createMediaElementSource(audioRef.current!).connect(node);
      node.connect(ctx.destination);
      audioCtx.current = ctx;
      analyser.current = node;
      fft.current = new Uint8Array(new ArrayBuffer(node.frequencyBinCount));
    }
    void audioCtx.current.resume().catch(() => setPhase("error"));
    scenario.current = full;
    setPhase(full ? "listening" : "starting");
  };

  const stop = (next: "idle" | "interrupted" | "error") => {
    audioRef.current?.pause();
    live.current = false;
    dead.current = false;
    setKilled(false);
    if (next === "interrupted") interrupt(bus);
    else if (phase === "reply") {
      bus.emit({ type: "stage-end", stage: "playback", at: performance.now(), ttfbMs: 0 });
    }
    setPhase(next);
  };

  useEffect(() => {
    const audio = audioRef.current!;
    return () => {
      audio.pause();
      void audioCtx.current?.close();
    };
  }, []);

  useEffect(() => {
    if (phase === "listening") return listen(bus, 3000, () => setPhase("thinking"));
    if (phase === "interrupted") return listen(bus, 1600, () => setPhase("idle"));
    if (phase === "thinking") {
      bus.emit({ type: "stt-result", result: { text: "Tell me more.", words: [] } });
      const timer = setTimeout(() => setPhase("starting"), 2600);
      return () => clearTimeout(timer);
    }
    if (phase === "starting") {
      const audio = audioRef.current!;
      let cancelled = false;
      audio.currentTime = 0;
      sharpen.current = new Desmoother();
      audio.play().then(() => {
        if (cancelled) return;
        live.current = true;
        bus.emit({ type: "stage-start", stage: "playback", at: performance.now() });
        setPhase("reply");
      }).catch(() => { if (!cancelled) setPhase("error"); });
      return () => { cancelled = true; };
    }
    if (phase === "reply" && scenario.current) {
      const timer = setTimeout(() => stop("interrupted"), 3800);
      return () => clearTimeout(timer);
    }
  }, [bus, phase]);

  return (
    <main className="shell bench">
      <header className="masthead">
        <h1>lip-sync bench</h1>
        <p>Preview a conversation with recorded speech. No microphone or access token needed.</p>
      </header>
      <section className="panel">
        <div className="panel-head">
          <span>Character behavior</span>
          <span className="spacer" />
          <span className="readout">{killed ? "signal cut" : phase}</span>
        </div>
        <div className="panel-body">
          <div className="behavior-layout">
            <Character bus={bus} source={source}
              session={phase === "idle" ? "ready" : phase === "error" ? "error" : "active"} />
            <div className="behavior-controls">
              <div className="transport">
                <button className="talk" onClick={() => running ? stop("idle") : start(true)}
                  disabled={!fixture}>{running ? "Stop" : "Run full scenario"}</button>
                <button className="settings-secondary" disabled={phase !== "reply"}
                  onClick={() => stop("interrupted")}>Interrupt</button>
              </div>
              <p className="hint">The character listens, thinks and starts a reply. The caller interrupts after a few seconds.</p>
              <FixturePicker value={fixtureId} disabled={running} onChange={setFixtureId} />
              <div className="transport">
                <button className="settings-secondary" disabled={!fixture || running}
                  onClick={() => start(false)}>Play recording</button>
                <button className="settings-secondary" disabled={phase !== "reply"} onClick={() => {
                  dead.current = !dead.current;
                  setKilled(dead.current);
                }}>{killed ? "Restore signal" : "Cut signal"}</button>
              </div>
              <button className="bench-error" onClick={() => stop(phase === "error" ? "idle" : "error")}>
                {phase === "error" ? "Reset connection" : "Simulate connection failure"}
              </button>
            </div>
          </div>
          <div className="bench-details">
            <dl className="bench-readout">
              <dt>level</dt>
              <dd>
                <div className="bench-meter">
                  <i style={{ width: `${Math.min(100, readout.level * 100)}%` }} />
                </div>
                <code>{readout.level.toFixed(3)}</code>
              </dd>
              <dt>shape</dt>
              <dd>
                <code>{readout.shape}</code>
              </dd>
              <dt>frame</dt>
              <dd>
                <code>{readout.frame}</code>
              </dd>
              <dt>rate</dt>
              <dd>
                <code>{readout.rate}</code>
                <span className="hint">changes/s — speech articulates at ~8–14</span>
              </dd>
            </dl>
            <p className="bench-phrase">{fixture?.text}</p>
          </div>
        </div>
      </section>
      <audio
        ref={audioRef}
        src={fixture ? `${import.meta.env.BASE_URL}fixtures/${fixture.audio}` : undefined}
        onEnded={() => stop("idle")}
        onError={() => stop("error")}
        preload="auto"
      />
    </main>
  );
}
