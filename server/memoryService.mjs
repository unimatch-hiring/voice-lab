const FILLER_RE = /^(?:hi|hello|hey|ok|okay|um|uh|yes|yeah|yep|no|nope|bye|thanks|привет|пока|да|нет|ага|угу|ок|ладно|спасибо)[.!?]*$/iu;
const AFFIRMATIVE_RE = /^(?:yes|yeah|yep|yup|confirm|both|all|all of them|do it|go ahead|erase them|delete them|delete both|delete all|erase all|yes,?\s*(?:please|delete(?:\s+(?:it|them|all|both))?|erase(?:\s+(?:it|them|all|both))?)|да|подтверждаю|(?:удали|удаляй)(?:\s+(?:их|оба|обе|все|всё))?|оба|обе|все|всё|да,?\s*(?:(?:удали|удаляй)(?:\s+(?:их|оба|обе|все|всё))?|все|всё|оба|обе|подтверждаю))[.!?]*$/iu;
const NEGATIVE_RE = /(?<![\p{L}\p{N}_])(?:no|nope|nah|cancel|keep|stop|never\s*mind|don['’]t|do\s+not|not|neither|нет|не\s+надо|отмена|оставь|оставляй|не\s+(?:удаляй|удалять|стирай)|ничего)(?![\p{L}\p{N}_])/iu;
const EXACT_NEGATIVE_RE = /^(?:no|nope|nah|cancel|never\s*mind|don['’]t|do\s+not|stop|(?:do\s+not|don['’]t)\s+(?:delete|erase)(?:\s+(?:it|them|all|both))?|keep(?:\s+(?:it|them|all|both))?|(?:no|nope),?\s*(?:thanks|cancel|never\s*mind|stop|don['’]t|do\s+not|(?:do\s+not|don['’]t)\s+(?:delete|erase)(?:\s+(?:it|them|all|both))?|keep(?:\s+(?:it|them|all|both))?)|yes,?\s*(?:cancel|never\s*mind|stop|don['’]t|do\s+not|(?:do\s+not|don['’]t)\s+(?:delete|erase)(?:\s+(?:it|them|all|both))?|keep(?:\s+(?:it|them|all|both))?)|нет|не\s+надо|отмена|ничего|оставь(?:\s+(?:их|оба|обе|все|всё))?|не\s+(?:удаляй|удалять|стирай)(?:\s+(?:их|оба|обе|все|всё))?|нет,?\s*(?:спасибо|не\s+надо|отмена|ничего|оставь(?:\s+(?:их|оба|обе|все|всё))?|не\s+(?:удаляй|удалять|стирай)(?:\s+(?:их|оба|обе|все|всё))?)|да,?\s*(?:не\s+надо|отмена|ничего|оставь(?:\s+(?:их|оба|обе|все|всё))?|не\s+(?:удаляй|удалять|стирай)(?:\s+(?:их|оба|обе|все|всё))?))[.!?]*$/iu;

export const FACT_CATEGORIES = Object.freeze(["pets", "hobbies", "family", "favorites", "general"]);

const CATEGORY_PATTERNS = [
  [
    "pets",
    /(?<![\p{L}\p{N}_])(?:pets?|dogs?|pupp(?:y|ies)|cats?|kittens?|hamsters?|rabbits?|bunn(?:y|ies)|parrots?|goldfish|turtles?|tortoises?|guinea\s+pigs?|питом(?:ец|ц\p{L}*)|собак\p{L}*|щен(?:ок|к\p{L}*|ят\p{L}*)|кошк\p{L}*|кот(?:а|у|ом|е|ы|ов|ам|ами|ах)?|кот[её]н(?:ок|к\p{L}*)|котят\p{L}*|хомя(?:к\p{L}*|ч\p{L}*)|попуга\p{L}*|кролик\p{L}*|черепа(?:х\p{L}*|ш\p{L}*)|рыбк\p{L}*|морск\p{L}*\s+свинк\p{L}*)(?![\p{L}\p{N}_])/iu,
  ],
  [
    "family",
    /(?<![\p{L}\p{N}_])(?:famil(?:y|ies)|mom|mother|mama|mommy|dad|father|papa|daddy|parents?|sisters?|brothers?|siblings?|grandma|grandmother|grandpa|grandfather|aunts?|uncles?|cousins?|twins?|семь(?:я|и|е|ю|ёй|ей|ям|ями|ях)|мам\p{L}*|пап\p{L}*|матер\p{L}*|от(?:ец|ц\p{L}*)|родите\p{L}*|сестр\p{L}*|сёстр\p{L}*|брат(?:а|у|ом|е|ья|ьев|ьям|ьями|ьях)?|брать(?:я|ев|ям|ями|ях)|бабушк\p{L}*|дедушк\p{L}*|т[её]т\p{L}*|дяд\p{L}*|близнец\p{L}*|двоюродн\p{L}*)(?![\p{L}\p{N}_])/iu,
  ],
  [
    "hobbies",
    /(?<![\p{L}\p{N}_])(?:hobb(?:y|ies)|draw(?:s|ing)?|paint(?:s|ing)?|sketch(?:es|ing)?|plays?|playing|music|piano|guitar|violin|drums|flute|sing(?:s|ing)?|danc(?:e|es|ing)|swim(?:s|ming)?|soccer|football|basketball|tennis|chess|lego|puzzles?|crafts?|crafting|read(?:s|ing)?|cook(?:s|ing)?|bak(?:e|es|ing)|skat(?:e|es|ing)|bik(?:e|es|ing)|cycling|karate|gymnastics|ballet|coding|robotics|хобби|увлечен\p{L}*|рису\p{L}*|рисова\p{L}*|леп\p{L}*|игра\p{L}*|игр\p{L}*|пианин\p{L}*|гитар\p{L}*|скрипк\p{L}*|барабан\p{L}*|музык\p{L}*|петь|по[её]т|танц\p{L}*|плава\p{L}*|футбол\p{L}*|баскетбол\p{L}*|теннис\p{L}*|шахмат\p{L}*|лего|пазл\p{L}*|конструктор\p{L}*|чита\p{L}*|чтени\p{L}*|ката\p{L}*|велосипед\p{L}*|самокат\p{L}*|ролик\p{L}*|гимнастик\p{L}*|балет\p{L}*|робототехник\p{L}*)(?![\p{L}\p{N}_])/iu,
  ],
  [
    "favorites",
    /(?<![\p{L}\p{N}_])(?:favo?rites?|prefers?|loves|обожа\p{L}*|любим(?:ый|ая|ое|ые|ого|ой|ому|ую|ым|ыми|ых))(?![\p{L}\p{N}_])/iu,
  ],
];

const SENSITIVE_PII_PATTERNS = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu,
  /(?:\+?\d[\d\s\-()]{6,}\d)/u,
  /(?<![\p{L}\p{N}_])\d{1,5}\s+(?:[\p{L}\p{N}.'-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|lane|ln|boulevard|blvd|drive|dr|way|court|ct|place|pl|circle|cir|terrace|ter|parkway|pkwy)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:apt|apartment|suite|ste|unit)\s*#?\s*\d+(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:улиц[ауеыой]?|ул\.?|проспект[ауе]?|пр\.?|переул(?:ок|к[ауе])|пер\.?|дом[ауе]?\s*(?:#|no\.?|№)?\s*\d+|д\.?\s*\d+|кв\.?\s*(?:№\s*)?\d+|квартир[ауеыой]?\s*(?:№\s*)?\d+)(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:elementary|middle|high)\s+school(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])(?:school|школ[ауеыой]?|гимнази(?:[яюи]|ей)|лице[йяюем])\s*(?:#|no\.?|№)?\s*\d+(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:[\p{Lu}][\p{L}'.-]+\s+){1,3}(?:School|Academy|Gymnasium|Lyceum|Elementary|High|Middle|Школа|Гимназия|Лицей)(?![\p{L}\p{N}_])/u,
  /(?<![\p{L}\p{N}_])(?:surname|last name|фамили(?:[яюи]|ей))(?![\p{L}\p{N}_])/iu,
  /(?<![\p{L}\p{N}_])(?:[Nn]ame\s+[Ii]s|[Ff]ull\s+[Nn]ame\s+[Ii]s|[Nn]amed|[Ii]\s+[Aa]m|[Cc]alled|[Зз]овут|[Ии]мя)\s+[\p{Lu}][\p{L}'-]+\s+[\p{Lu}][\p{L}'-]+(?![\p{L}\p{N}_])/u,
];

/** Deterministic zero-LLM fact categorization aligned with FactCategory union. */
export function classifyFactCategory(text) {
  const clean = String(text ?? "").trim();
  if (!clean) return "general";
  for (const [category, pattern] of CATEGORY_PATTERNS) {
    if (pattern.test(clean)) return category;
  }
  return "general";
}

function normalizeFactText(text) {
  return String(text ?? "").trim().replace(/\s+/g, " ");
}

function isSafeChildFact(text) {
  const clean = normalizeFactText(text);
  if (clean.length < 3 || clean.length > 160) return false;
  return !SENSITIVE_PII_PATTERNS.some((re) => re.test(clean));
}

function isSkippableUtterance(text) {
  const compact = normalizeFactText(text);
  if (compact.replace(/\s+/g, "").length < 4) return true;
  return FILLER_RE.test(compact);
}

/**
 * Pure domain service orchestrating fact extraction, PII filtering,
 * deterministic categorization, erasureEpoch race checks, and voice-delete resolution.
 */
export function createMemoryService({ store, llm }) {
  const getEpoch = async () => (typeof store.erasureEpoch === "function" ? await store.erasureEpoch() : 0);

  return {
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
      const existingFacts = await store.list();
      const existingById = new Map(existingFacts.map((f) => [f.id, f]));

      // Resolve an in-flight ambiguous voice delete before interpreting a fresh utterance.
      const validPending = (Array.isArray(pendingDeleteIds) ? pendingDeleteIds : []).filter((id) =>
        existingById.has(id),
      );
      if (validPending.length > 0) {
        if (confirmPending === true || (confirmPending !== false && AFFIRMATIVE_RE.test(cleanText) && !NEGATIVE_RE.test(cleanText))) {
          const { deletedIds, facts } = await store.deleteIds(validPending);
          return {
            status: deletedIds.length > 0 ? "deleted" : "noop",
            deletedIds,
            addedFacts: [],
            ambiguousCandidates: [],
            facts,
          };
        }
        if (confirmPending === false || EXACT_NEGATIVE_RE.test(cleanText)) {
          return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
        }
      }

      if (isSkippableUtterance(cleanText)) {
        return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: existingFacts };
      }

      const epochBefore = await getEpoch();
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
        return { status: "llm_unavailable", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: latestFacts };
      }

      if (epochAfter !== epochBefore) {
        return { status: "noop", deletedIds: [], addedFacts: [], ambiguousCandidates: [], facts: latestFacts };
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
          status: "ambiguous",
          deletedIds: [],
          addedFacts: [],
          ambiguousCandidates,
          facts: latestFacts,
        };
      }

      if (validDeleteIds.length >= 1) {
        const { deletedIds, facts } = await store.deleteIds(validDeleteIds);
        return {
          status: deletedIds.length > 0 ? "deleted" : "noop",
          deletedIds,
          addedFacts: [],
          ambiguousCandidates: [],
          facts,
        };
      }

      const safeAdditions = (Array.isArray(analysis.add) ? analysis.add : [])
        .filter(isSafeChildFact)
        .map((factText) => ({
          text: normalizeFactText(factText),
          category: classifyFactCategory(factText),
        }));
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
