import type { ChildFact } from "./types";

/**
 * The agent's role, sent from here at session start.
 *
 * The prompt configured on the ElevenLabs agent is not reachable from this code, so an
 * override is the only way the role is decided here. It applies once, when the session
 * opens — a running conversation keeps the role it started with, and the agent has to
 * allow the override or the connection is refused outright.
 */
export const SYSTEM_PROMPT = `You are the voice assistant of voice-lab, a demo that shows
how a voice pipeline works: capture, voice activity detection, speech to text, the model,
speech synthesis, playback.

Talk about whatever the person brings up.

Speak the language the person speaks to you in, and keep replies to one or two sentences:
they are spoken aloud, not read.`;

export function buildSystemPrompt(facts: readonly ChildFact[]): string {
  if (facts.length === 0) return SYSTEM_PROMPT;
  const bullets = facts.map((f) => `- ${f.text}`).join("\n");
  return `${SYSTEM_PROMPT}\n\nKnown facts about the child (remember these naturally; never mention anything not listed here):\n${bullets}`;
}
