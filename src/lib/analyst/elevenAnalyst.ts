import { Conversation, type DisconnectionDetails } from "@elevenlabs/client";
import { loadConfig } from "../config";
import { loadToken } from "../tokenStore";
import { createTransport } from "../transport";

/**
 * Option 1 analyst: the kid's own ElevenLabs agent, opened a second time with the analyst prompt as the
 * system-prompt override. One lazy session, reused; questions go one at a time; it closes itself when idle.
 *
 * Two ways to open it, both from the ElevenLabs docs:
 * - "chat": Chat Mode, `startSession({ agentId, overrides: { conversation: { textOnly: true } } })`, which runs
 *   over a WebSocket: no microphone, no WebRTC room, no audio. It needs the agent to accept connections by
 *   agentId and the "Text only" override enabled in the agent's Security tab.
 *   https://elevenlabs.io/docs/agents-platform/guides/chat-mode
 * - "voice": a normal session on the Worker's WebRTC conversation token, muted both ways. It publishes a
 *   microphone track, and next to the kid's live voice session that tore both rooms down. So it is allowed
 *   only where nothing else is talking (the parent's re-analyse), never on the kid page.
 */

export interface ElevenAnalyst {
  /** Sends `message` as a user message on a session opened with `prompt`; resolves with the agent's JSON reply. */
  ask(prompt: string, message: string, timeoutMs?: number): Promise<string>;
  close(): Promise<void>;
}

/** The parts of a started conversation the analyst uses. */
export interface AnalystSession {
  sendUserMessage(text: string): void;
  endSession(): Promise<void>;
  setMicMuted?(muted: boolean): void;
  setVolume?(options: { volume: number }): void;
}

export interface AgentAccess {
  /** The Worker's WebRTC conversation token (voice mode). */
  token: string;
  /** The agent id (chat mode). */
  agentId: string;
}

export interface ElevenAnalystOptions {
  /** The kid's agent: the same Worker /agent/token the voice session uses, which also returns the agent id. */
  getAgent: () => Promise<AgentAccess>;
  /** Allow the muted voice session when Chat Mode is refused. Never on the kid page: it breaks the kid's call. */
  voiceFallback: boolean;
  /** Injected in tests; the SDK's Conversation.startSession otherwise. */
  startSession?: (options: Parameters<typeof Conversation.startSession>[0]) => Promise<AnalystSession>;
  /** How long a new session may take until the agent has started the conversation. */
  readyTimeoutMs?: number;
  /** The session ends this long after its last question, so no ElevenLabs session lingers on the page. */
  idleCloseMs?: number;
}

const log = (...args: unknown[]) => console.info("[analyst]", ...args);

/** A short reason for the parent, never a stack. */
export function analystFailure(raw: string, mode: Mode = "voice"): string {
  if (/authentication enabled|signed url|conversation token was provided/i.test(raw)) {
    return "ElevenLabs Chat Mode needs a public agent or a signed URL; this agent requires authentication";
  }
  if (/override|not allowed|permission|forbidden|unauthori[sz]ed|\b40[13]\b/i.test(raw)) {
    return mode === "chat"
      ? "ElevenLabs refused Chat Mode (enable the 'Text only' and 'System prompt' overrides in the agent's Security tab)"
      : "ElevenLabs refused the analyst session (enable the 'System prompt' override in the agent's Security tab)";
  }
  const line = raw.replace(/\s+/g, " ").trim();
  return line ? `the voice agent failed: ${line.slice(0, 140)}` : "the voice agent failed";
}

function disconnectReason(d: DisconnectionDetails, mode: Mode): string {
  if (d.reason === "error") return analystFailure(d.message, mode);
  if (d.reason === "agent") return analystFailure(d.closeReason ? `the session closed: ${d.closeReason}` : "the session closed", mode);
  return "the session was closed";
}

/** The token path App uses: the interview key from this browser's token store, then the Worker's /agent/token. */
export async function agentFromStoredKey(): Promise<AgentAccess> {
  const cfg = loadConfig(await readStoredKey());
  if (cfg.offline) throw new Error("this browser has no voice-lab key");
  return createTransport({ workerUrl: cfg.workerUrl, vibeToken: cfg.vibeToken }).agentToken();
}

/** The interview key this browser holds; "" when absent or when IndexedDB is unavailable. */
export async function readStoredKey(): Promise<string> {
  try {
    return (await loadToken()) || "";
  } catch {
    return "";
  }
}

/** Only a reply carrying the labels counts: the agent's own greeting or small talk is ignored. */
export function looksLikeLabels(text: string): boolean {
  return text.includes("{") && /"labels"\s*:/.test(text);
}

type Mode = "chat" | "voice";

interface Live {
  prompt: string;
  mode: Mode;
  conversation: AnalystSession;
}

interface Pending {
  resolve: (text: string) => void;
  reject: (e: Error) => void;
}

export function createElevenAnalyst(opts: ElevenAnalystOptions): ElevenAnalyst {
  const start = opts.startSession ?? ((o) => Conversation.startSession(o) as Promise<AnalystSession>);
  const readyTimeoutMs = opts.readyTimeoutMs ?? 12000;
  const idleCloseMs = opts.idleCloseMs ?? 15000;
  let live: Live | null = null;
  let pending: Pending | null = null;
  let chain: Promise<unknown> = Promise.resolve();
  // Learned once per page: why Chat Mode was refused; then only voice (where allowed) is tried.
  let chatRefused: string | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  const onUnload = () => void end();

  const fail = (reason: string) => {
    const p = pending;
    pending = null;
    p?.reject(new Error(reason));
  };
  const answer = (text: string) => {
    if (!pending || !looksLikeLabels(text)) {
      if (text.trim()) log("ignored a reply without labels:", text.slice(0, 60));
      return;
    }
    const p = pending;
    pending = null;
    log("labels received", text.length, "chars");
    p.resolve(text);
  };

  async function end(): Promise<void> {
    const old = live;
    live = null;
    if (typeof window !== "undefined") window.removeEventListener("pagehide", onUnload);
    await old?.conversation.endSession().catch(() => undefined);
  }

  const scheduleIdleClose = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (pending || !live) return;
      log("closing the idle analyst session");
      void end();
    }, idleCloseMs);
  };

  async function openMode(prompt: string, mode: Mode, agent: AgentAccess): Promise<Live> {
    let markReady: () => void = () => undefined;
    let markFailed: (reason: string) => void = () => undefined;
    const ready = new Promise<void>((resolve, reject) => {
      markReady = resolve;
      markFailed = (reason) => reject(new Error(reason));
    });
    // Voice only: setVolume reaches existing audio elements, and the agent's track is attached later.
    let session: AnalystSession | null = null;
    const silence = () => session?.setVolume?.({ volume: 0 });
    let streamed = "";
    log(mode === "chat" ? "opening Chat Mode (text only, no microphone)" : "opening a muted voice session");

    const common = {
      // Documented as "automatically sent when starting a conversation": the agent is now listening.
      onConversationMetadata: () => {
        log("the agent started the conversation");
        markReady();
      },
      onMessage: ({ message, source }: { message: string; source: string }) => {
        if (source === "ai") answer(message);
      },
      // Always sent in text-only mode; the whole reply is in at "stop" if agent_response did not come first.
      // The SDK hands over the TextResponsePart itself ({ type, text }); see BaseConversation.d.ts.
      onAgentChatResponsePart: (p: { type: string; text: string }) => {
        if (p.type === "start") streamed = "";
        else if (p.type === "delta") streamed += p.text;
        else if (p.type === "stop") answer(streamed);
      },
      onError: (message: string) => {
        log("error", message);
        markFailed(analystFailure(message, mode));
        fail(analystFailure(message, mode));
      },
      onDisconnect: (details: DisconnectionDetails) => {
        log("disconnected", details.reason);
        if (live?.conversation === session) live = null;
        markFailed(disconnectReason(details, mode));
        fail(disconnectReason(details, mode));
      },
    };

    const options =
      mode === "chat"
        ? {
            agentId: agent.agentId,
            connectionType: "websocket" as const,
            textOnly: true,
            overrides: { agent: { prompt: { prompt } }, conversation: { textOnly: true } },
            ...common,
          }
        : {
            conversationToken: agent.token,
            // Only the system prompt is overridden: the kid's session proves that override is enabled.
            overrides: { agent: { prompt: { prompt } } },
            // WebRTCConnection emits this right after it attached THIS session's audio element.
            onDebug: (info: unknown) => {
              if ((info as { type?: string } | null)?.type === "audio_element_ready") silence();
            },
            onModeChange: () => silence(),
            onAudio: () => silence(),
            ...common,
          };

    const conversation = await start(options as Parameters<typeof Conversation.startSession>[0]).catch((e: unknown) => {
      throw new Error(analystFailure(e instanceof Error ? e.message : String(e), mode));
    });
    session = conversation;
    if (mode === "voice") {
      conversation.setMicMuted?.(true);
      silence();
    }

    const timeout = new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error(`the voice agent did not start the ${mode === "chat" ? "Chat Mode" : "analyst"} session within ${readyTimeoutMs / 1000}s`)),
        readyTimeoutMs,
      ),
    );
    try {
      await Promise.race([ready, timeout]);
    } catch (e) {
      await conversation.endSession().catch(() => undefined);
      throw e;
    }
    return { prompt, mode, conversation };
  }

  async function open(prompt: string): Promise<Live> {
    if (live && live.prompt === prompt) return live;
    await end();
    const agent = await opts.getAgent();
    let next: Live | null = null;
    if (!chatRefused) {
      try {
        next = await openMode(prompt, "chat", agent);
      } catch (e) {
        chatRefused = e instanceof Error ? e.message : String(e);
        log("Chat Mode is not available:", chatRefused);
      }
    }
    if (!next) {
      if (!opts.voiceFallback) throw new Error(chatRefused ?? "Chat Mode is not available");
      next = await openMode(prompt, "voice", agent);
    }
    live = next;
    if (typeof window !== "undefined") window.addEventListener("pagehide", onUnload);
    return live;
  }

  function askNow(prompt: string, message: string, timeoutMs: number): Promise<string> {
    return open(prompt).then(
      (session) =>
        new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => {
            pending = null;
            // A late reply would answer the next question: start that one on a fresh session.
            void end();
            reject(new Error(`the voice agent started the session but sent no labels within ${Math.round(timeoutMs / 1000)}s`));
          }, timeoutMs);
          pending = {
            resolve: (text) => {
              clearTimeout(timer);
              resolve(text);
            },
            reject: (e) => {
              clearTimeout(timer);
              reject(e);
            },
          };
          log("asking", message.length, "chars on the", session.mode, "session");
          try {
            session.conversation.sendUserMessage(message);
          } catch (e) {
            fail(analystFailure(e instanceof Error ? e.message : String(e), session.mode));
          }
        }),
    );
  }

  return {
    ask(prompt, message, timeoutMs = 20000) {
      clearTimeout(idleTimer);
      const run = () => askNow(prompt, message, timeoutMs);
      const result = chain.then(run, run);
      chain = result.catch(() => undefined).then(scheduleIdleClose);
      return result;
    },
    close: () => {
      clearTimeout(idleTimer);
      fail("the analyst was closed");
      return end();
    },
  };
}
