const FILLER_RE = /^(?:hi|hello|hey|ok|okay|um|uh|yes|yeah|yep|no|nope|bye|thanks|привет|пока|да|нет|ага|угу|ок|ладно|спасибо)[.!?]*$/iu;
const AFFIRMATIVE_RE = /^(?:yes|yeah|yep|yup|confirm|both|all|all of them|do it|go ahead|erase them|delete them|delete both|delete all|erase all|yes,?\s*(?:please|delete(?:\s+(?:it|them|all|both))?|erase(?:\s+(?:it|them|all|both))?)|да|подтверждаю|удали(?:\s+(?:их|оба|все))?|удаляй|оба|все|да,?\s*(?:удали|удаляй|все|оба|подтверждаю))[.!?]*$/iu;
const NEGATIVE_RE = /(?<![\p{L}\p{N}_])(?:no|nope|nah|cancel|keep|stop|never\s*mind|don't|do\s+not|not|neither|нет|не\s+надо|отмена|оставь|не\s+удаляй|ничего)(?![\p{L}\p{N}_])/iu;
const EXACT_NEGATIVE_RE = /^(?:no|nope|nah|cancel|never\s*mind|don't|stop|keep(?:\s+(?:them|all|both))?|no,?\s*(?:thanks|keep(?:\s+(?:them|all|both))?)|нет|не\s+надо|отмена|оставь(?:\s+(?:их|оба|все))?|не\s+удаляй|ничего)[.!?]*$/iu;

const SENSITIVE_PII_PATTERNS = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu,
  /(?:\+?\d[\d\s\-()]{6,}\d)/u,
  /(?<![\p{L}\p{N}_])\d{1,5}\s+(?:[\p{L}\p{N}.'-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|lane|ln|boulevard|blvd|drive|dr|way|court|ct|place|pl|circle|cir|terrace|ter|parkway|pkwy)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:apt|apartment|suite|ste|unit)\s*#?\s*\d+(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:улиц[ауеыой]?|ул\.?|проспект[ауе]?|пр\.?|переул(?:ок|к[ауе])|пер\.?|дом\s*\d+|д\.?\s*\d+|кв\.?\s*\d+|квартир[ауеыой]?\s*\d+)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:elementary|middle|high)\s+school(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:school|школ[ауеыой]?|гимнази[яюией]|лице[йяюем])\s*(?:#|no\.?|№)?\s*\d+(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:[\p{Lu}][\p{L}'.-]+\s+){1,3}(?:School|Academy|Gymnasium|Lyceum|Elementary|High|Middle|Школа|Гимназия|Лицей)(?![\p{L}\p{N}_])/u,
  /(?<![\p{L}\p{N}_])(?:surname|last name|фамили[яюией])(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:[Nn]ame\s+[Ii]s|[Ff]ull\s+[Nn]ame\s+[Ii]s|[Nn]amed|[Ii]\s+[Aa]m|[Cc]alled|[Зз]овут|[Ии]мя)\s+[\p{Lu}][\p{Ll}'-]+\s+[\p{Lu}][\p{Ll}'-]+(?![\p{L}\p{N}_])/u,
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
        if (confirmPending === false || EXACT_NEGATIVE_RE.test(cleanText)) {
          return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
        }
      }

      if (isSkippableUtterance(cleanText)) {
        return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
      }

      const analysis = await llm.analyzeUtterance({
        text: cleanText,
        existingFacts,
        pendingDeleteIds: validPending,
        vibeToken,
      });

      // Re-read after the async LLM call so any fact deleted concurrently via ?parent is never resurrected.
      const latestFacts = await store.list();
      const latestById = new Map(latestFacts.map((f) => [f.id, f]));

      if (!analysis.ok) {
        return { status: "llm_unavailable", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: latestFacts };
      }

      const validDeleteIds = [...new Set(analysis.deleteIds)].filter((id) => latestById.has(id));
      const validAmbiguous = [...new Set(analysis.deleteAmbiguous)].filter((id) => latestById.has(id));

      if (validAmbiguous.length > 0 || (validDeleteIds.length > 1 && validPending.length === 0)) {
        const candidateIds = validAmbiguous.length > 0 ? validAmbiguous : validDeleteIds;
        const ambiguousCandidates = candidateIds.map((id) => latestById.get(id)).filter(Boolean);
        return {
          status: "ambiguous",
          deletedIds: [],
          addedFacts: [],
          ambiguousCandidates,
          facts: latestFacts,
        };
      }

      if (validDeleteIds.length >= 1) {
        const { deletedIds, facts } = await store.deleteIds(validDeleteIds);
        return { status: "deleted", deletedIds, addedFacts: [], ambiguousCandidates: [], facts };
      }

      const safeAdditions = analysis.add.filter(isSafeChildFact);
      if (safeAdditions.length === 0) {
        return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: latestFacts };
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
