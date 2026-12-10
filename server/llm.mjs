import { FACT_CATEGORIES } from "./textPolicy.mjs";

const DEFAULT_WORKER_URL = "https://voice-lab-token-minter.shupilkin.workers.dev";
const DEFAULT_MODEL = "openai/gpt-4o-mini";
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_COMPLETION_TOKENS = 300;
const CATEGORY_UNION = FACT_CATEGORIES.map((c) => JSON.stringify(c)).join("|");
const CATEGORY_LIST = JSON.stringify(FACT_CATEGORIES);

const SYSTEM_INSTRUCTIONS = `You maintain a child's memory bullets for a friendly voice assistant.
Given existing stored facts (each with id and text) and one new child utterance, return STRICT JSON ONLY:
{"add": [{"text": string, "category": ${CATEGORY_UNION}}], "deleteIds": string[], "deleteAmbiguous": string[]}

Rules:
1. "add": extract concise third-person facts the child explicitly shared about themselves (e.g. "Name is Leo", "Has a dog named Max", "Likes drawing dinosaurs") and assign each fact's "category" strictly from ${CATEGORY_LIST} regardless of input language.
   NEVER extract duplicates of existing facts.
   NEVER extract sensitive PII: home/street address, phone number, email, school name, or full surname.
2. "deleteIds": ONLY when the child asks to forget/delete a specific fact and exactly one existing fact clearly matches, return its exact id.
3. "deleteAmbiguous": when the child expresses a delete/forget intent that matches multiple existing facts OR is unclear/broad, return the matching candidate ids here and leave "deleteIds" empty.
4. When "pendingDeleteIds" is provided (previously ambiguous candidates) and the child clarifies which candidate(s) to forget vs keep (e.g. "just the dinosaurs, not robots"), put ONLY the selected candidate id(s) into "deleteIds".
5. Never include commentary or markdown fences; output valid JSON only.`;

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
        const payloadFacts = (Array.isArray(existingFacts) ? existingFacts : [])
          .slice(0, 50)
          .map((f) => ({ id: f.id, text: f.text }));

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
            messages: [
              { role: "system", content: SYSTEM_INSTRUCTIONS },
              {
                role: "user",
                content: JSON.stringify({
                  existingFacts: payloadFacts,
                  ...(Array.isArray(pendingDeleteIds) && pendingDeleteIds.length > 0
                    ? { pendingDeleteIds }
                    : {}),
                  utterance: text,
                }),
              },
            ],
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
