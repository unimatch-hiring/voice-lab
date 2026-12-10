const FILLER_RE = /^(?:hi|hello|hey|ok|okay|um|uh|yes|yeah|yep|no|nope|bye|thanks|привет|пока|да|нет|ага|угу|ок|ладно|спасибо)[.!?]*$/i;
const AFFIRMATIVE_RE = /\b(?:yes|yeah|yep|sure|confirm|ok|okay|delete|erase|both|all|да|давай|удали|удаляй|подтверждаю|оба|все)\b/i;
const NEGATIVE_RE = /\b(?:no|nope|cancel|keep|stop|never\s*mind|don't|нет|не\s+надо|отмена|оставь|не\s+удаляй)\b/i;

const SENSITIVE_PII_PATTERNS = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /\b(?:\+?\d[\d\s\-()]{6,}\d)\b/,
  /\b\d{1,5}\s+[A-Za-zА-Яа-яЁё]+\s+(?:street|st|avenue|ave|road|rd|lane|ln|boulevard|blvd|drive|dr)\b/i,
  /\b(?:улица|ул\.|проспект|пр\.|переулок|пер\.|дом\s*\d+|кв\.?\s*\d+)\b/i,
  /\b(?:elementary|middle|high)\s+school\b|\bschool\s*(?:#|no\.?|№)?\s*\d+\b|\bшкола\s*(?:№|#)?\s*\d+\b/i,
  /\b(?:surname|last name|фамилия)\b/i,
];

function isSafeChildFact(text) {
  const clean = String(text ?? "").trim();
  if (clean.length < 3 || clean.length > 160) return false;
  return !SENSITIVE_PII_PATTERNS.some((re) => re.test(clean));
}

function isSkippableUtterance(text) {
  const compact = String(text ?? "").trim().replace(/\s+/g, " ");
  if (compact.replace(/\s+/g, "").length < 4) return true;
  return FILLER_RE.test(compact);
}

/**
 * Pure domain service orchestrating fact extraction, PII filtering,
 * and deterministic single vs ambiguous voice-delete resolution.
 */
export function createMemoryService({ store, llm }) {
  return {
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
      const existingFacts = await store.list();
      const existingById = new Map(existingFacts.map((f) => [f.id, f]));

      // Resolve an in-flight ambiguous voice delete before interpreting a fresh utterance.
      const validPending = (Array.isArray(pendingDeleteIds) ? pendingDeleteIds : []).filter((id) =>
        existingById.has(id),
      );
      if (validPending.length > 0) {
        if (confirmPending === true || (confirmPending !== false && AFFIRMATIVE_RE.test(cleanText) && !NEGATIVE_RE.test(cleanText))) {
          const { deletedIds, facts } = await store.deleteIds(validPending);
          return { status: "deleted", deletedIds, addedFacts: [], ambiguousCandidates: [], facts };
        }
        if (confirmPending === false || NEGATIVE_RE.test(cleanText)) {
          return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
        }
      }

      if (isSkippableUtterance(cleanText)) {
        return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
      }

      const analysis = await llm.analyzeUtterance({
        text: cleanText,
        existingFacts,
        vibeToken,
      });

      if (!analysis.ok) {
        return { status: "llm_unavailable", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
      }

      const validDeleteIds = [...new Set(analysis.deleteIds)].filter((id) => existingById.has(id));
      const validAmbiguous = [...new Set(analysis.deleteAmbiguous)].filter((id) => existingById.has(id));

      if (validAmbiguous.length > 0 || validDeleteIds.length > 1) {
        const candidateIds = validAmbiguous.length > 0 ? validAmbiguous : validDeleteIds;
        const ambiguousCandidates = candidateIds.map((id) => existingById.get(id)).filter(Boolean);
        return {
          status: "ambiguous",
          deletedIds: [],
          addedFacts: [],
          ambiguousCandidates,
          facts: existingFacts,
        };
      }

      if (validDeleteIds.length === 1) {
        const { deletedIds, facts } = await store.deleteIds(validDeleteIds);
        return { status: "deleted", deletedIds, addedFacts: [], ambiguousCandidates: [], facts };
      }

      const safeAdditions = analysis.add.filter(isSafeChildFact);
      if (safeAdditions.length === 0) {
        return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
      }

      const { addedFacts, facts } = await store.addMany(safeAdditions);
      return {
        status: addedFacts.length > 0 ? "updated" : "noop",
        deletedIds: [],
        addedFacts,
        ambiguousCandidates: [],
        facts,
      };
    },
  };
}
