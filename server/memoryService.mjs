import { createTextPolicy, DEFAULT_CATEGORY, FACT_CATEGORIES } from "./textPolicy.mjs";

export { FACT_CATEGORIES };

export const UTTERANCE_STATUS = Object.freeze({
  UPDATED: "updated",
  DELETED: "deleted",
  AMBIGUOUS: "ambiguous",
  NOOP: "noop",
  LLM_UNAVAILABLE: "llm_unavailable",
});

const defaultTextPolicy = createTextPolicy();

/** Deterministic category fallback aligned with FactCategory union. */
export function classifyFactCategory(text, policy = defaultTextPolicy) {
  return policy.classifyCategory(text);
}

function extractCandidateFact(item) {
  if (typeof item === "string") {
    return { text: item, category: null };
  }
  if (item && typeof item === "object" && typeof item.text === "string") {
    return { text: item.text, category: item.category ?? null };
  }
  return null;
}

/**
 * Pure domain service orchestrating fact extraction, injected TextPolicy
 * guardrails/categorization, erasureEpoch race checks, and voice-delete resolution.
 */
export function createMemoryService({ store, llm, textPolicy = createTextPolicy() }) {
  const getEpoch = async () => (typeof store.erasureEpoch === "function" ? await store.erasureEpoch() : 0);
  const storageKind = typeof store?.storageKind === "string" && store.storageKind.trim() ? store.storageKind : "unknown";

  return {
    storageKind,

    async checkHealth() {
      if (typeof store.ping === "function") {
        return await store.ping();
      }
      return true;
    },

    listFacts() {
      return store.list();
    },

    deleteFact(id) {
      return store.deleteIds([id]);
    },

    deleteBatch(ids) {
      return store.deleteIds(ids);
    },

    clearFacts() {
      return store.clear();
    },

    async processUtterance({ text, vibeToken, pendingDeleteIds = [], confirmPending } = {}) {
      const cleanText = String(text ?? "").trim();
      const [existingFacts, epochBefore] = await Promise.all([store.list(), getEpoch()]);
      const existingById = new Map(existingFacts.map((f) => [f.id, f]));

      // Resolve an in-flight ambiguous voice delete before interpreting a fresh utterance.
      const validPending = (Array.isArray(pendingDeleteIds) ? pendingDeleteIds : []).filter((id) =>
        existingById.has(id),
      );
      if (validPending.length > 0) {
        const confirmed =
          confirmPending === true ||
          (confirmPending !== false && textPolicy.isAffirmative(cleanText) && !textPolicy.isNegative(cleanText));
        if (confirmed) {
          const { deletedIds, facts } = await store.deleteIds(validPending);
          return {
            status: deletedIds.length > 0 ? UTTERANCE_STATUS.DELETED : UTTERANCE_STATUS.NOOP,
            deletedIds,
            addedFacts: [],
            ambiguousCandidates: [],
            facts,
          };
        }
        if (confirmPending === false || textPolicy.isExactNegative(cleanText)) {
          return { status: UTTERANCE_STATUS.NOOP, deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
        }
      }

      if (textPolicy.isSkippable(cleanText)) {
        return { status: UTTERANCE_STATUS.NOOP, deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
      }

      const analysis = await llm.analyzeUtterance({
        text: cleanText,
        existingFacts,
        pendingDeleteIds: validPending,
        vibeToken,
      });

      // Re-read epoch + facts after await so stale LLM output from before clear/delete is dropped.
      const [epochAfter, latestFacts] = await Promise.all([getEpoch(), store.list()]);
      const latestById = new Map(latestFacts.map((f) => [f.id, f]));

      if (!analysis?.ok) {
        return { status: UTTERANCE_STATUS.LLM_UNAVAILABLE, deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: latestFacts };
      }

      if (epochAfter !== epochBefore) {
        return { status: UTTERANCE_STATUS.NOOP, deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: latestFacts };
      }

      const validDeleteIds = [...new Set(Array.isArray(analysis.deleteIds) ? analysis.deleteIds : [])].filter((id) =>
        latestById.has(id),
      );
      const validAmbiguous = [...new Set(Array.isArray(analysis.deleteAmbiguous) ? analysis.deleteAmbiguous : [])].filter(
        (id) => latestById.has(id),
      );

      if (validAmbiguous.length > 0 || (validDeleteIds.length > 1 && validPending.length === 0)) {
        const candidateIds = validAmbiguous.length > 0 ? validAmbiguous : validDeleteIds;
        const ambiguousCandidates = candidateIds.map((id) => latestById.get(id)).filter(Boolean);
        return {
          status: UTTERANCE_STATUS.AMBIGUOUS,
          deletedIds: [],
          addedFacts: [],
          ambiguousCandidates,
          facts: latestFacts,
        };
      }

      if (validDeleteIds.length >= 1) {
        const { deletedIds, facts } = await store.deleteIds(validDeleteIds);
        return {
          status: deletedIds.length > 0 ? UTTERANCE_STATUS.DELETED : UTTERANCE_STATUS.NOOP,
          deletedIds,
          addedFacts: [],
          ambiguousCandidates: [],
          facts,
        };
      }

      const safeAdditions = [];
      for (const raw of Array.isArray(analysis.add) ? analysis.add : []) {
        const candidate = extractCandidateFact(raw);
        if (!candidate || !textPolicy.isSafeFact(candidate.text)) continue;
        const normalizedText = textPolicy.normalizeFact(candidate.text);
        const llmCategory = textPolicy.normalizeCategory(candidate.category);
        const category =
          llmCategory && llmCategory !== DEFAULT_CATEGORY ? llmCategory : textPolicy.classifyCategory(normalizedText);
        safeAdditions.push({ text: normalizedText, category });
      }
      if (safeAdditions.length === 0) {
        return { status: UTTERANCE_STATUS.NOOP, deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: latestFacts };
      }

      const { addedFacts, facts } = await store.addMany(safeAdditions);
      return {
        status: addedFacts.length > 0 ? UTTERANCE_STATUS.UPDATED : UTTERANCE_STATUS.NOOP,
        deletedIds: [],
        addedFacts,
        ambiguousCandidates: [],
        facts,
      };
    },
  };
}
