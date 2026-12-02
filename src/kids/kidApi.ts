import type {
  AnalystInputRequest,
  AnalystInputResponse,
  ApiError,
  DeviceAttributes,
  ForgetRequest,
  ForgetTarget,
  InstructionsResponse,
  KidConversationResponse,
  KidSessionRequest,
  KidSessionResponse,
  LinkInfoResponse,
  MessageRequest,
  MessageResponse,
  Target,
} from "../../server/contract";

const DEFAULT_BASE =
  (import.meta.env?.VITE_KIDS_SERVER_URL as string | undefined) ?? "http://localhost:8790";

export class DeviceChangedError extends Error {
  constructor() {
    super("device-changed");
    this.name = "DeviceChangedError";
  }
}

export class KidApiError extends Error {
  constructor(
    readonly code: ApiError["error"] | "network" | "unknown",
    readonly status: number,
  ) {
    super(code);
    this.name = "KidApiError";
  }
}

export interface KidApiOptions {
  device: DeviceAttributes;
  /** Read on every call, so a new sign-in is picked up without rebuilding the client. */
  getSession: () => string | null;
  fetch?: typeof fetch;
  baseUrl?: string;
}

export function createKidApi(opts: KidApiOptions) {
  const base = opts.baseUrl ?? DEFAULT_BASE;
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = { "x-device": JSON.stringify(opts.device) };
    const session = opts.getSession();
    if (session) headers["x-kid-session"] = session;
    if (body !== undefined) headers["content-type"] = "application/json";
    let res: Response;
    try {
      res = await doFetch(`${base}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new KidApiError("network", 0);
    }
    if (res.ok) return (await res.json()) as T;
    const err = (await res.json().catch(() => ({}))) as Partial<ApiError>;
    if (res.status === 401 && err.error === "device-changed") throw new DeviceChangedError();
    throw new KidApiError(err.error ?? "unknown", res.status);
  }

  return {
    linkInfo: (linkToken: string) =>
      call<LinkInfoResponse>("GET", `/api/kid/link/${encodeURIComponent(linkToken)}`),
    createSession: (linkToken: string, password: string) =>
      call<KidSessionResponse>("POST", "/api/kid/session", {
        linkToken,
        password,
        device: opts.device,
      } satisfies KidSessionRequest),
    instructions: () => call<InstructionsResponse>("GET", "/api/kid/instructions"),
    /** The analyst's prompt and input for a kid message; the browser asks the kid's voice agent with them. */
    analystInput: (text: string) =>
      call<AnalystInputResponse>("POST", "/api/kid/analyst-input", { text } satisfies AnalystInputRequest),
    postMessage: (m: MessageRequest) => call<MessageResponse>("POST", "/api/kid/messages", m),
    conversation: () => call<KidConversationResponse>("GET", "/api/kid/conversation"),
    forget: (target: ForgetTarget) =>
      call<KidConversationResponse>("POST", "/api/kid/forget", { target } satisfies ForgetRequest),
  };
}

export type KidApi = ReturnType<typeof createKidApi>;
