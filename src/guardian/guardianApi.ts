import type {
  AnalystInputResponse,
  ApiError,
  AuthResponse,
  ConversationResponse,
  ConversationsResponse,
  CreateKidRequest,
  DeleteMarkedResponse,
  Id,
  InstructionsResponse,
  KidProfile,
  KidResponse,
  KidsResponse,
  ReanalyzeRequest,
  Target,
} from "../../server/contract";

export class GuardianApiError extends Error {
  constructor(
    readonly code: ApiError["error"] | "network",
    readonly status: number,
    message?: string,
  ) {
    super(message ?? code);
  }
}

/** What a re-analysis reports about the AI run; the server may omit it. */
export interface ReanalyzeResponse extends ConversationResponse {
  ai?: { used: number; total: number; error?: string };
}

export interface GuardianApiOptions {
  baseUrl?: string;
  fetch?: typeof fetch;
  getToken?: () => string | null;
}

export function createGuardianApi(opts: GuardianApiOptions = {}) {
  const base = opts.baseUrl ?? import.meta.env.VITE_KIDS_SERVER_URL ?? "http://localhost:8790";
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const headers: Record<string, string> = {};
    const token = opts.getToken?.();
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";
    let res: Response;
    try {
      res = await doFetch(`${base}/api${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new GuardianApiError("network", 0, "Could not reach the server");
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = data as Partial<ApiError>;
      throw new GuardianApiError(err.error ?? "bad-request", res.status, err.message);
    }
    return data as T;
  }

  const kid = (id: Id) => `/kids/${encodeURIComponent(id)}`;
  return {
    signup: (email: string, password: string) =>
      call<AuthResponse>("POST", "/parents/signup", { email, password }),
    signin: (email: string, password: string) =>
      call<AuthResponse>("POST", "/parents/signin", { email, password }),
    listKids: () => call<KidsResponse>("GET", "/kids"),
    createKid: (req: CreateKidRequest) => call<KidResponse>("POST", "/kids", req),
    setPassword: (kidId: Id, password: string) =>
      call<KidResponse>("PUT", `${kid(kidId)}/password`, { password }),
    updateProfile: (kidId: Id, profile: KidProfile) =>
      call<KidResponse>("PUT", `${kid(kidId)}/profile`, { profile }),
    conversations: (kidId: Id) => call<ConversationsResponse>("GET", `${kid(kidId)}/conversations`),
    mark: (kidId: Id, conversationId: Id, target: Target, repeatable: boolean) =>
      call<ConversationResponse>("POST", `${kid(kidId)}/marks`, { conversationId, target, repeatable }),
    unmark: (kidId: Id, markId: Id, conversationId: Id) =>
      call<ConversationResponse>(
        "DELETE",
        `${kid(kidId)}/marks/${encodeURIComponent(markId)}?conversationId=${encodeURIComponent(conversationId)}`,
      ),
    deleteMarked: (kidId: Id, conversationId: Id) =>
      call<DeleteMarkedResponse>("POST", `${kid(kidId)}/delete-marked`, { conversationId }),
    /** The analyst's prompt and the kid messages in batches, for the browser to ask the kid's voice agent. */
    analystInput: (kidId: Id, conversationId: Id) =>
      call<AnalystInputResponse>("POST", `${kid(kidId)}/analyst-input`, { conversationId }),
    reanalyze: (kidId: Id, conversationId: Id, analyst: Omit<ReanalyzeRequest, "conversationId"> = {}) =>
      call<ReanalyzeResponse>("POST", `${kid(kidId)}/reanalyze`, { conversationId, ...analyst } satisfies ReanalyzeRequest),
    instructions: (kidId: Id) => call<InstructionsResponse>("GET", `${kid(kidId)}/instructions`),
  };
}

export type GuardianApi = ReturnType<typeof createGuardianApi>;
