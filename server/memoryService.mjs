const FILLER_RE = /^(?:hi|hello|hey|ok|okay|um|uh|yes|yeah|yep|no|nope|bye|thanks|привет|пока|да|нет|ага|угу|ок|ладно|спасибо)[.!?]*$/i;
const AFFIRMATIVE_RE = /^(?:yes|yeah|yep|yup|sure|confirm|ok|okay|both|all|all of them|do it|go ahead|erase them|delete them|delete both|delete all|erase all|yes,?\s*(?:please|delete(?:\s+(?:it|them|all|both))?|erase(?:\s+(?:it|them|all|both))?)|да|давай|удали(?:\s+(?:их|оба|все))?|удаляй|подтверждаю|оба|все|да,?\s*(?:удали|удаляй|все|оба))[.!?]*$/i;
const NEGATIVE_RE = /\b(?:no|nope|nah|cancel|keep|stop|never\s*mind|don't|do\s+not|not|neither|нет|не\s+надо|отмена|оставь|не\s+удаляй|ничего)\b/i;
const EXACT_NEGATIVE_RE = /^(?:no|nope|nah|cancel|never\s*mind|don't|stop|keep(?:\s+(?:them|all|both))?|no,?\s*(?:thanks|keep(?:\s+(?:them|all|both))?)|нет|не\s+надо|отмена|оставь(?:\s+(?:их|оба|все))?|не\s+удаляй|ничего)[.!?]*$/i;

const SENSITIVE_PII_PATTERNS = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /(?:\+?\d[\d\s\-()]{6,}\d)/,
  /\b\d{1,5}\s+(?:[A-Za-zА-Яа-яЁё0-9.'-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|lane|ln|boulevard|blvd|drive|dr|way|court|ct|place|pl|circle|cir|terrace|ter|parkway|pkwy)\b/i,
  /\b(?:apt|apartment|suite|ste|unit)\s*#?\s*\d+\b/i,
  /\b(?:улица|ул\.|проспект|пр\.|переулок|пер\.|дом\s*\d+|кв\.?\s*\d+|квартира\s*\d+)\b/i,
  /\b(?:elementary|middle|high)\s+school\b|\b(?:school|школа)\s*(?:#|no\.?|№)?\s*\d+\b/i,
  /\b(?:[A-Z][A-Za-z'.-]{1,}\s+){1,3}(?:School|Academy|Gymnasium|Lyceum|Elementary|High|Middle)\b/,
  /\b(?:surname|last name|фамилия)\b/i,
  /\b(?:[Nn]ame\s+[Ii]s|[Ff]ull\s+[Nn]ame\s+[Ii]s|[Nn]amed|[Ii]\s+[Aa]m|[Cc]alled|[Зз]овут)\s+[A-ZА-ЯЁ][a-zа-яё'-]+\s+[A-ZА-ЯЁ][a-zа-яё'-]+\b/,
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
