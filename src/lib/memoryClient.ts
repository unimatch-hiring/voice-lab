import type { ChildFact } from "./types";

export interface MemoryClientConfig {
  memoryUrl: string;
  vibeToken?: string;
  timeoutMs?: number;
}

export interface HealthStatus {
  ok: boolean;
  storage?: string;
}

export interface UtteranceResponse {
  status: "updated" | "deleted" | "ambiguous" | "noop" | "llm_unavailable";
  facts: ChildFact[];
  addedFacts: ChildFact[];
  deletedIds: string[];
  ambiguousCandidates: ChildFact[];
}

export interface MemoryClient {
  checkHealth?(): Promise<HealthStatus>;
  listFacts(): Promise<ChildFact[]>;
  deleteFact(id: string): Promise<{ deletedIds: string[]; facts: ChildFact[] }>;
  deleteBatch(ids: string[]): Promise<{ deletedIds: string[]; facts: ChildFact[] }>;
  clearFacts(): Promise<{ deletedIds: string[]; facts: ChildFact[] }>;
  submitUtterance(params: {
    text: string;
    pendingDeleteIds?: string[];
    confirmPending?: boolean;
  }): Promise<UtteranceResponse>;
}

export class MemoryClientError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
  ) {
    super(`memory server ${path} failed: ${status}`);
    this.name = "MemoryClientError";
  }
}

const DEFAULT_TIMEOUT_MS = 12_000;

export function createMemoryClient(
  cfg: MemoryClientConfig,
  fetchImpl: typeof fetch = fetch,
): MemoryClient & { checkHealth(): Promise<HealthStatus> } {
  const baseUrl = cfg.memoryUrl.replace(/\/+$/, "");
  const timeoutMs = cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const doFetch = async (path: string, init: RequestInit = {}): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        ...(cfg.vibeToken ? { "x-vibe-token": cfg.vibeToken } : {}),
      };
      return await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const response = await doFetch(path, init);
    if (!response.ok) throw new MemoryClientError(path, response.status);
    return (await response.json()) as T;
  };

  return {
    async checkHealth() {
      const response = await doFetch("/api/health", { method: "GET" });
      if (response.status === 503) {
        const data = (await response.json().catch(() => null)) as
          | { ok?: unknown; storage?: unknown }
          | null;
        return {
          ok: false,
          storage: typeof data?.storage === "string" ? data.storage : "sqlite",
        };
      }
      if (!response.ok) throw new MemoryClientError("/api/health", response.status);
      const data = (await response.json()) as { ok?: unknown; storage?: unknown };
      return typeof data?.storage === "string"
        ? { ok: Boolean(data.ok), storage: data.storage }
        : { ok: Boolean(data?.ok) };
    },

    async listFacts() {
      const data = await request<{ facts?: ChildFact[] }>("/api/facts", { method: "GET" });
      return Array.isArray(data.facts) ? data.facts : [];
    },

    deleteFact(id) {
      return request(`/api/facts/${encodeURIComponent(id)}`, { method: "DELETE" });
    },

    deleteBatch(ids) {
      return request("/api/facts/delete-batch", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
    },

    clearFacts() {
      return request("/api/facts", { method: "DELETE" });
    },

    submitUtterance({ text, pendingDeleteIds, confirmPending }) {
      return request("/api/memory/utterance", {
        method: "POST",
        body: JSON.stringify({ text, pendingDeleteIds, confirmPending }),
      });
    },
  };
}
