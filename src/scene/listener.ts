import type { PipelineEvent } from "../lib/types";

type Level = Extract<PipelineEvent, { type: "audio-level" }>;

// Only for visual feedback during a confirmed speech lane. Never opens a
// microphone lane or interrupts playback. Older fixtures have no unit tag.
export function activity({ kind, rms }: Level) {
  const full = kind === "rms" ? 0.06 : kind === "volume" ? 0.24 : 1;
  return Math.max(0, Math.min(1, rms / full));
}
