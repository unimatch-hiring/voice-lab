import { afterEach, expect, test, vi } from "vitest";
import { AgentSession } from "./agentSession";
import { SYSTEM_PROMPT } from "../persona";
import { EventBus } from "../events";
import type { PipelineEvent, TurnMetrics } from "../types";
import { TurnModel } from "../../scene/turnModel";

/** Captures the callbacks the SDK would have received, so they can be fired by hand. */
const handlers: Record<string, (arg?: unknown) => void> = {};
/** What the session asked the SDK for, so the handshake itself can be asserted on. */
let startOptions: Record<string, unknown> = {};
/** What the SDK's microphone analyser would read right now. */
let inputVolume = 0;

vi.mock("@elevenlabs/client", () => ({
  Conversation: {
    startSession: async (opts: Record<string, unknown>) => {
      startOptions = opts;
      for (const [key, value] of Object.entries(opts)) {
        if (typeof value === "function") handlers[key] = value as () => void;
      }
      return {
        endSession: async () => {},
        getOutputVolume: () => 0,
        getInputVolume: () => inputVolume,
        getOutputByteFrequencyData: () => new Uint8Array(1024),
      };
    },
  },
}));

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  inputVolume = 0;
});

const PROXY_URL = "wss://worker.test/agent/ws?ticket=t";

async function harness() {
  const bus = new EventBus();
  const events: PipelineEvent[] = [];
  bus.on((e) => events.push(e));

  const turns: TurnMetrics[] = [];

  const session = new AgentSession({
    bus,
    transport: { agentToken: async () => ({ url: PROXY_URL }) } as never,
    onTurn: (m) => turns.push(m),
    onEnded: () => {},
  });

  await session.start();
  return { session, events, turns };
}

const lanes = (events: PipelineEvent[], type: "stage-start" | "stage-end") =>
  events.filter((e) => e.type === type).map((e) => (e as { stage: string }).stage);

test("the model's stage is reported", async () => {
  // `Mode` is only "speaking" | "listening" — there is no "thinking". Mapping the absent
  // third value to `llm` left the lane permanently empty and `metrics.stages.llm` unset,
  // which is the one number this product exists to show.
  const { events } = await harness();

  handlers.onAsrInitiationMetadata?.();
  handlers.onMessage?.({ message: "привет", source: "user" } as never);

  expect(lanes(events, "stage-start"), "llm opens once recognition is done").toContain("llm");
});

test("the model's stage closes when audio starts coming back", async () => {
  const { events } = await harness();

  handlers.onMessage?.({ message: "привет", source: "user" } as never);
  handlers.onAudio?.();

  expect(lanes(events, "stage-end")).toContain("llm");
  expect(lanes(events, "stage-start"), "synthesis takes over").toContain("tts");
});

test("a turn is reported when listening resumes", async () => {
  const { turns } = await harness();

  handlers.onModeChange?.({ mode: "speaking" } as never);
  handlers.onModeChange?.({ mode: "listening" } as never);

  expect(turns.length, "returning to listening ends the turn").toBe(1);
});

test("a disconnect closes every open lane", async () => {
  // Otherwise a stage stays open forever behind a dead socket.
  const { events } = await harness();

  handlers.onAsrInitiationMetadata?.();
  handlers.onModeChange?.({ mode: "speaking" } as never);
  handlers.onDisconnect?.({ reason: "agent" } as never);

  const closed = lanes(events, "stage-end");
  expect(closed).toContain("stt");
  expect(closed).toContain("playback");
});

test("the session connects to the Worker's socket, never to the agent by id", async () => {
  await harness();

  expect(startOptions.signedUrl).toBe(PROXY_URL);
  expect(startOptions.connectionType).toBe("websocket");
  expect(startOptions).not.toHaveProperty("agentId");
  expect(startOptions).not.toHaveProperty("conversationToken");
});

test("the role is sent with the handshake, not left to the agent's own prompt", async () => {
  await harness();

  const overrides = startOptions.overrides as
    | { agent?: { prompt?: { prompt?: string } } }
    | undefined;
  expect(overrides?.agent?.prompt?.prompt).toBe(SYSTEM_PROMPT);
});

test("the token counter starts over on every turn instead of growing for the whole call", async () => {
  const { events } = await harness();
  const say = (text: string) => handlers.onAgentChatResponsePart?.({ text } as never);

  handlers.onModeChange?.({ mode: "listening" } as never);
  say("one ");
  say("two ");
  say("three");
  handlers.onModeChange?.({ mode: "speaking" } as never);
  handlers.onModeChange?.({ mode: "listening" } as never);
  say("four");

  const model = new TurnModel();
  for (const e of events) model.apply(e);
  expect(model.tokens).toBe(1);
});

test("end to end is the turn's wall-clock time, not the sum of overlapping stages", async () => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const { turns } = await harness();
  const at = (t: number, fire: () => void) => {
    now = t;
    fire();
  };

  at(0, () => handlers.onModeChange?.({ mode: "listening" } as never));
  at(100, () => handlers.onAsrInitiationMetadata?.());
  at(500, () => handlers.onMessage?.({ message: "hi", source: "user" } as never));
  at(800, () => handlers.onAudio?.());
  at(800, () => handlers.onModeChange?.({ mode: "speaking" } as never));
  at(2000, () => handlers.onModeChange?.({ mode: "listening" } as never));

  expect(turns[0].totalMs).toBe(2000);
});

test("the candidate starting to talk opens the vad lane without detector scores", async () => {
  // The live agent sends neither vad_score nor asr_initiation_metadata, so the character
  // never saw speech begin: the microphone level is all the page has.
  vi.useFakeTimers();
  const { events } = await harness();

  inputVolume = 0.3;
  vi.advanceTimersByTime(100);

  expect(lanes(events, "stage-start")).toContain("vad");
});

test("a pause between words keeps the vad lane open, silence closes it", async () => {
  vi.useFakeTimers();
  const { events } = await harness();

  inputVolume = 0.3;
  vi.advanceTimersByTime(100);
  inputVolume = 0;
  vi.advanceTimersByTime(150);
  expect(lanes(events, "stage-end"), "a short pause").not.toContain("vad");

  vi.advanceTimersByTime(400);
  expect(lanes(events, "stage-end")).toContain("vad");
});

test("the microphone stands down once the agent sends detector scores", async () => {
  vi.useFakeTimers();
  const { events } = await harness();

  handlers.onVadScore?.({ vadScore: 0.1 } as never);
  inputVolume = 0.3;
  vi.advanceTimersByTime(100);

  expect(lanes(events, "stage-start")).not.toContain("vad");
});

test("the agent's own voice in the microphone is not the candidate speaking", async () => {
  vi.useFakeTimers();
  const { events } = await harness();

  handlers.onModeChange?.({ mode: "speaking" } as never);
  inputVolume = 0.3;
  vi.advanceTimersByTime(100);

  expect(lanes(events, "stage-start")).not.toContain("vad");
});

test("a confirmed interruption ends playback once, before the next capture turn", async () => {
  const { events, turns, session } = await harness();
  handlers.onModeChange({ mode: "speaking" });
  handlers.onVadScore({ vadScore: 1 });
  expect(turns).toHaveLength(0);
  handlers.onInterruption({});
  expect(session.mouthSpectrum()).toBeNull();
  handlers.onModeChange({ mode: "listening" });
  handlers.onModeChange({ mode: "speaking" });
  handlers.onModeChange({ mode: "listening" });
  expect(events.filter(e => e.type === "turn-end")).toMatchObject([
    { interrupted: true, metrics: turns[0] },
    { interrupted: false, metrics: turns[1] },
  ]);
  expect(events.findIndex(e => e.type === "turn-end")).toBeLessThan(
    events.findIndex(e => e.type === "turn-start"),
  );
  await session.stop();
});
