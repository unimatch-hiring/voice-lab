import type { ChildFact } from "./types";

export interface MemoryClientConfig {
  memoryUrl: string;
  vibeToken?: string;
  timeoutMs?: number;
}

export interface UtteranceResponse {
  status: "updated" | "deleted" | "ambiguous" | "noop" | "llm_unavailable";
  facts: ChildFact[];
  addedFacts: ChildFact[];
  deletedIds: string[];
  ambiguousCandidates: ChildFact[];
}

export interface MemoryClient {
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
): MemoryClient {
  const baseUrl = cfg.memoryUrl.replace(/\/+$/, "");
  const timeoutMs = cfg.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const request = async <T>(path: string, init: RequestInit = {}): Promise<T> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        ...(cfg.vibeToken ? { "x-vibe-token": cfg.vibeToken } : {}),
      };
      const response = await fetchImpl(`${baseUrl}${path}`, {
        ...init,
        signal: controller.signal,
        headers: { ...headers, ...(init.headers as Record<string, string> | undefined) },
      });
      if (!response.ok) throw new MemoryClientError(path, response.status);
      return (await response.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  };

  return {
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
