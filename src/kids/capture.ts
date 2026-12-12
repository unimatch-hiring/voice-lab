import type { AnalystInputResponse, MessageRequest } from "../../server/contract";
import type { PipelineEvent } from "../lib/types";

export interface CaptureOptions {
  onError?: (e: unknown) => void;
  /** Called after each message is stored. */
  onPosted?: () => void;
  /** The kid's voice agent as a text-only analyst; without it kid messages go to the server unlabelled. */
  analyst?: { ask: (prompt: string, message: string) => Promise<string> };
}

export interface CaptureApi {
  postMessage: (m: MessageRequest) => Promise<unknown>;
  analystInput?: (text: string) => Promise<AnalystInputResponse>;
}

/** The analyst's reply for a kid message, or why there is none: the server falls back to the rules with it. */
async function analyse(api: CaptureApi, analyst: NonNullable<CaptureOptions["analyst"]>, text: string): Promise<Pick<MessageRequest, "analystReply" | "analystError">> {
  try {
    if (!api.analystInput) throw new Error("no analyst input route");
    const input = await api.analystInput(text);
    return { analystReply: await analyst.ask(input.prompt, input.batches[0]) };
  } catch (e) {
    return { analystError: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Turns pipeline events into stored messages, one at a time, in arrival order. A kid message waits for the
 * analyst first; that runs while the kid hears the answer, so the voice turn never waits for it.
 */
export function createCapture(api: CaptureApi, opts: CaptureOptions = {}): (e: PipelineEvent) => void {
  let chain: Promise<void> = Promise.resolve();

  const enqueue = (speaker: MessageRequest["speaker"], raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const analyst = opts.analyst;
    chain = chain
      .then(async () => {
        const labelled = speaker === "kid" && analyst ? await analyse(api, analyst, text) : {};
        return api.postMessage({ speaker, text, ...labelled });
      })
      .then(() => opts.onPosted?.())
      .catch((e) => {
        try {
          opts.onError?.(e);
        } catch {
          // A failing reporter must not break the chain.
        }
      });
  };

  // audio-level arrives ~100 Hz: the type check is the only work done for it.
  return (e) => {
    if (e.type === "stt-result") enqueue("kid", e.result.text);
    else if (e.type === "agent-reply") enqueue("agent", e.text);
  };
}
