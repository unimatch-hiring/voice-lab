import type { Engine } from "./pipeline/session";

export interface TransportConfig {
  workerUrl: string;
  vibeToken: string;
}

export interface LlmMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface Transport {
  /** Session token for ElevenLabs Agents; the API key stays in the Worker. */
  agentToken(): Promise<{ token: string; agentId: string }>;
  /** Short-lived Deepgram grant; it only has to be valid while the socket opens. */
  deepgramToken(): Promise<{ token: string }>;
  /** Which engine this key was set to in the admin page. */
  engine(): Promise<Engine>;
  /** One completion through the Worker's OpenAI-compatible LLM proxy; returns the reply text. */
  chat(messages: LlmMessage[], model: string): Promise<string>;
}

type FetchLike = typeof fetch;

/** The Worker answered, but not with 2xx: the status says whose fault it was. */
export class WorkerError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
  ) {
    super(`token-minter ${path} failed: ${status}`);
    this.name = "WorkerError";
  }
}

export function createTransport(cfg: TransportConfig, fetchImpl: FetchLike = fetch): Transport {
  const post = async (path: string, body?: unknown): Promise<Response> => {
    const r = await fetchImpl(`${cfg.workerUrl}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-vibe-token": cfg.vibeToken },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!r.ok) throw new WorkerError(path, r.status);
    return r;
  };

  return {
    /** Session token for ElevenLabs Agents, minted by the Worker. */
    agentToken: async () => {
      const r = await post("/agent/token");
      return (await r.json()) as { token: string; agentId: string };
    },

    deepgramToken: async () => {
      const r = await post("/deepgram-token");
      return (await r.json()) as { token: string };
    },

    engine: async () => {
      const r = await post("/engine");
      const { engine } = (await r.json()) as { engine?: string };
      return engine === "deepgram" ? "deepgram" : "elevenlabs";
    },

    chat: async (messages, model) => {
      const r = await post("/llm/v1/chat/completions", { model, messages });
      const body = (await r.json()) as { choices?: { message?: { content?: unknown } }[] };
      const content = body.choices?.[0]?.message?.content;
      return typeof content === "string" ? content : "";
    },
  };
}
