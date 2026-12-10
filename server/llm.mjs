import { createExtractionPromptBuilder } from "./promptBuilder.mjs";

const DEFAULT_WORKER_URL = "https://voice-lab-token-minter.shupilkin.workers.dev";
const DEFAULT_MODEL = "openai/gpt-4o-mini";
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_COMPLETION_TOKENS = 300;

function extractJsonObject(raw) {
  const trimmed = String(raw ?? "").trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

function factList(value, limit = 5) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const entry of value) {
    if (out.length >= limit) break;
    if (typeof entry === "string") {
      const clean = entry.trim();
      if (clean) out.push({ text: clean });
      continue;
    }
    if (entry && typeof entry === "object" && typeof entry.text === "string") {
      const clean = entry.text.trim();
      if (!clean) continue;
      const category = typeof entry.category === "string" ? entry.category.trim().toLowerCase() : undefined;
      out.push(category ? { text: clean, category } : { text: clean });
    }
  }
  return out;
}

function idList(value, limit = 10) {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v) => typeof v === "string")
    .map((v) => v.trim())
    .filter(Boolean)
    .slice(0, limit);
}

/**
 * @typedef {Object} LlmClient
 * @property {(input: {text: string, existingFacts: Array<object>, pendingDeleteIds?: string[], vibeToken?: string}) => Promise<object>} analyzeUtterance
 *
 * Calls the existing Worker /llm/v1/chat/completions OpenRouter proxy without modifying worker/.
 * Fails open on network, auth, or malformed JSON errors without logging secrets or child facts.
 */
export function createWorkerLlmClient({
  workerUrl = DEFAULT_WORKER_URL,
  defaultToken = "",
  model = DEFAULT_MODEL,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  fetchImpl = fetch,
  promptBuilder = createExtractionPromptBuilder(),
} = {}) {
  const baseUrl = String(workerUrl || DEFAULT_WORKER_URL).replace(/\/+$/, "");

  return {
    async analyzeUtterance({ text, existingFacts, pendingDeleteIds = [], vibeToken }) {
      const token = String(vibeToken || defaultToken || "").trim();
      if (!token) {
        return { ok: false, reason: "missing_token", add: [], deleteIds: [], deleteAmbiguous: [] };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetchImpl(`${baseUrl}/llm/v1/chat/completions`, {
          method: "POST",
          signal: controller.signal,
          headers: {
            "content-type": "application/json",
            "x-vibe-token": token,
          },
          body: JSON.stringify({
            model,
            max_tokens: MAX_COMPLETION_TOKENS,
            temperature: 0,
            response_format: promptBuilder.responseFormat,
            messages: promptBuilder.buildMessages({ text, existingFacts, pendingDeleteIds }),
          }),
        });

        if (!response.ok) {
          return {
            ok: false,
            reason: `upstream_${response.status}`,
            add: [],
            deleteIds: [],
            deleteAmbiguous: [],
          };
        }

        const body = await response.json();
        const content = body?.choices?.[0]?.message?.content ?? "";
        const parsed = extractJsonObject(content);
        if (!parsed || typeof parsed !== "object") {
          return { ok: false, reason: "invalid_json", add: [], deleteIds: [], deleteAmbiguous: [] };
        }

        return {
          ok: true,
          add: factList(parsed.add, 5),
          deleteIds: idList(parsed.deleteIds, 10),
          deleteAmbiguous: idList(parsed.deleteAmbiguous, 10),
        };
      } catch (err) {
        return {
          ok: false,
          reason: err?.name === "AbortError" ? "timeout" : "network_error",
          add: [],
          deleteIds: [],
          deleteAmbiguous: [],
        };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
