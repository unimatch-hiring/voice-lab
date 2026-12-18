import type { PipelineEvent } from "../lib/types";

type Level = Extract<PipelineEvent, { type: "audio-level" }>;

// Only for visual feedback during a confirmed speech lane. Never opens a
// microphone lane or interrupts playback. Older fixtures have no unit tag.
export function activity({ kind, rms }: Level) {
  const full = kind === "rms" ? 0.06 : kind === "volume" ? 0.24 : 1;
  return Math.max(0, Math.min(1, rms / full));
}

export class Listener {
  private since: number | null = null;
  private lastVoice = -Infinity;
  private nextNod = 0;
  private pause: ReturnType<typeof setTimeout> | undefined;

  constructor(private nod: () => void) {}

  voice() {
    const now = performance.now();
    if (now - this.lastVoice > 900) this.since = now;
    this.lastVoice = now;
    clearTimeout(this.pause);
    this.pause = undefined;
  }

  // Some sources expose only the boundaries of a speech lane.
  endLane() {
    this.lastVoice = performance.now();
  }

  quiet() {
    if (this.pause || this.since === null || this.lastVoice - this.since < 3000) return;
    if (this.lastVoice < this.nextNod) return;
    this.pause = setTimeout(() => {
      this.reset();
      this.nextNod = performance.now() + 6000 + Math.random() * 4000;
      this.nod();
    }, 180);
  }

  reset() {
    clearTimeout(this.pause);
    this.pause = undefined;
    this.since = null;
    this.lastVoice = -Infinity;
  }
}
