import type { EventBus } from "../lib/events";

// Feed the same events as a live candidate. Vary syllable peaks and pauses
// on the microphone side only. The agent's voice always comes from the file.
export function listen(bus: EventBus, duration: number, done: () => void) {
  bus.emit({ type: "stage-start", stage: "stt", at: performance.now() });
  const envelope = [0.012, 0.035, 0.052, 0.021, 0.008, 0.026, 0.041, 0.016, 0, 0];
  let i = 0;
  const samples = setInterval(() => {
    bus.emit({ type: "audio-level", kind: "rms", rms: envelope[i++ % envelope.length], at: performance.now() });
  }, 80);
  const timer = setTimeout(done, duration);
  return () => {
    clearInterval(samples);
    clearTimeout(timer);
    bus.emit({ type: "stage-end", stage: "stt", at: performance.now(), ttfbMs: 0 });
  };
}

export function interrupt(bus: EventBus) {
  const at = performance.now();
  bus.emit({ type: "stage-end", stage: "playback", at, ttfbMs: 0 });
  bus.emit({
    type: "turn-end", at, interrupted: true,
    metrics: { stages: {}, totalMs: 0, llmTokens: 0, ttsChars: 0 },
  });
  bus.emit({ type: "turn-start", at });
}
