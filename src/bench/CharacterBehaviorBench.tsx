import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EventBus } from "../lib/events";
import type { Expression } from "../scene/expression";
import { Character } from "../scene/Character";

const EMPTY_METRICS = { stages: {}, totalMs: 0, llmTokens: 0, ttsChars: 0 };

export const EXPRESSION_EXAMPLES: Record<Expression, string> = {
  neutral: "That sounds clear.",
  greeting: "Hello! It is good to meet you.",
  curious: "What changed after that?",
  explaining: "Here is the longer explanation. ".repeat(6),
  repeat: "Could you repeat that?",
  goodbye: "Goodbye, and take care!",
};

type Phase = "idle" | "listening" | "nod" | "thinking" | "reply" | "interrupted";
type Schedule = (fn: () => void, delay: number) => ReturnType<typeof setTimeout>;

/** A complete deterministic interaction for visual QA, with no microphone or service. */
export function runBehaviorScenario(
  bus: EventBus,
  speaking: (value: boolean) => void,
  phase: (value: Phase) => void,
  schedule: Schedule = setTimeout,
) {
  const timers: ReturnType<typeof setTimeout>[] = [];
  const at = (delay: number, fn: () => void) => timers.push(schedule(fn, delay));
  const level = (delay: number, rms: number) => at(delay, () => {
    bus.emit({ type: "audio-level", kind: "rms", rms, at: performance.now() });
  });

  bus.emit({ type: "stage-error", stage: "capture", at: performance.now(), message: "reset" });
  speaking(false);
  phase("listening");
  bus.emit({ type: "stage-start", stage: "stt", at: performance.now() });
  for (let delay = 0; delay <= 3100; delay += 50) level(delay, 0.04);
  for (let delay = 3150; delay <= 3350; delay += 50) level(delay, 0);
  at(3350, () => phase("nod"));
  at(3650, () => {
    bus.emit({ type: "stage-end", stage: "stt", at: performance.now(), ttfbMs: 0 });
    bus.emit({ type: "stt-result", result: { text: "Tell me more about the role.", words: [] } });
    phase("thinking");
  });
  at(4250, () => {
    bus.emit({ type: "agent-reply", text: EXPRESSION_EXAMPLES.curious, at: performance.now() });
    bus.emit({ type: "stage-start", stage: "playback", at: performance.now() });
    speaking(true);
    phase("reply");
  });
  at(6000, () => {
    speaking(false);
    bus.emit({ type: "stage-end", stage: "playback", at: performance.now(), ttfbMs: 0 });
    bus.emit({
      type: "turn-end",
      at: performance.now(),
      metrics: EMPTY_METRICS,
      interrupted: true,
    });
    bus.emit({ type: "turn-start", at: performance.now() });
    bus.emit({ type: "stage-start", stage: "stt", at: performance.now() });
    bus.emit({ type: "audio-level", kind: "rms", rms: 0.04, at: performance.now() });
    phase("interrupted");
  });
  at(6800, () => {
    bus.emit({ type: "stage-end", stage: "stt", at: performance.now(), ttfbMs: 0 });
    phase("idle");
  });

  return () => timers.forEach(clearTimeout);
}

function spectrum() {
  const value = new Uint8Array(1024);
  value.fill(190, 13, 104);
  return value;
}

export function CharacterBehaviorBench() {
  const bus = useMemo(() => new EventBus(), []);
  const output = useRef(false);
  const timers = useRef<(() => void) | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [expression, setExpression] = useState<Expression>("greeting");
  const signal = useMemo(spectrum, []);
  const source = useCallback(() => output.current ? signal : null, [signal]);
  const setSpeaking = (value: boolean) => { output.current = value; };

  useEffect(() => () => timers.current?.(), []);

  const stop = () => {
    timers.current?.();
    timers.current = null;
    setSpeaking(false);
  };
  const preview = () => {
    stop();
    bus.emit({ type: "stage-error", stage: "capture", at: performance.now(), message: "reset" });
    bus.emit({ type: "agent-reply", text: EXPRESSION_EXAMPLES[expression], at: performance.now() });
    bus.emit({ type: "stage-start", stage: "playback", at: performance.now() });
    setSpeaking(true);
    setPhase("reply");
  };
  const interrupt = () => {
    setSpeaking(false);
    bus.emit({ type: "stage-end", stage: "playback", at: performance.now(), ttfbMs: 0 });
    bus.emit({ type: "turn-end", at: performance.now(), metrics: EMPTY_METRICS, interrupted: true });
    bus.emit({ type: "turn-start", at: performance.now() });
    setPhase("interrupted");
  };

  return (
    <section className="panel behavior-bench">
      <div className="panel-head">
        <span className="mode" data-live={phase !== "idle"}>character behavior</span>
        <span className="spacer" />
        <span className="readout" aria-live="polite">{phase}</span>
      </div>
      <div className="panel-body behavior-layout">
        <div className="behavior-controls">
          <button className="talk" onClick={() => {
            stop();
            timers.current = runBehaviorScenario(bus, setSpeaking, setPhase);
          }}>Run full scenario</button>
          <p className="hint">
            A long candidate answer produces one nod, then thinking, a curious reply and a confirmed interruption.
          </p>
          <label className="bench-field">
            <span>expression</span>
            <select value={expression} onChange={(event) => setExpression(event.target.value as Expression)}>
              {Object.keys(EXPRESSION_EXAMPLES).map((name) => <option key={name}>{name}</option>)}
            </select>
          </label>
          <div className="settings-row">
            <button type="button" onClick={preview}>Preview reply</button>
            <button type="button" className="settings-secondary" onClick={interrupt}>Interrupt</button>
          </div>
          <p className="bench-phrase">No microphone, token or network connection is used.</p>
        </div>
        <Character bus={bus} source={source} session="active" />
      </div>
    </section>
  );
}
