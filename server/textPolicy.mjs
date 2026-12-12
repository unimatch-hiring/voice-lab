import { enLocalePack } from "./locales/en.mjs";
import { ruLocalePack } from "./locales/ru.mjs";

export const DEFAULT_CATEGORY = "general";
export const FACT_CATEGORIES = Object.freeze(["pets", "hobbies", "family", "favorites", DEFAULT_CATEGORY]);

const CATEGORY_SET = new Set(FACT_CATEGORIES);

/** Normalize a raw category string to a valid FactCategory, or return fallback when invalid. */
export function normalizeCategory(value, fallback = null) {
  if (typeof value !== "string") return fallback;
  const clean = value.trim().toLowerCase();
  return CATEGORY_SET.has(clean) ? clean : fallback;
}

/** Language-agnostic structural PII rules (emails and phone numbers). */
export const UNIVERSAL_PII_PATTERNS = Object.freeze([
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/iu,
  /(?:\+?\d[\d\s\-()]{6,}\d)/u,
]);

export const DEFAULT_LOCALE_PACKS = Object.freeze([enLocalePack, ruLocalePack]);

function asPatternArray(list) {
  return Array.isArray(list) ? list.filter((p) => p instanceof RegExp) : [];
}

function asCategoryEntries(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(
    (entry) =>
      Array.isArray(entry) &&
      typeof entry[0] === "string" &&
      CATEGORY_SET.has(entry[0]) &&
      entry[1] instanceof RegExp,
  );
}

/**
 * @typedef {Object} TextPolicy
 * @property {(text: string) => string} normalizeFact
 * @property {(value: unknown) => string | null} normalizeCategory
 * @property {(text: string) => boolean} isSkippable
 * @property {(text: string) => boolean} isAffirmative
 * @property {(text: string) => boolean} isNegative
 * @property {(text: string) => boolean} isExactNegative
 * @property {(text: string) => boolean} isSafeFact
 * @property {(text: string) => string} classifyCategory
 *
 * Factory assembling a pluggable text-processing policy from universal structural
 * checks and declarative locale packs (OCP/Strategy without hardcoded language literals).
 */
export function createTextPolicy({
  locales = DEFAULT_LOCALE_PACKS,
  universalPiiPatterns = UNIVERSAL_PII_PATTERNS,
  minUtteranceChars = 4,
  minFactLength = 3,
  maxFactLength = 160,
} = {}) {
  const packs = Array.isArray(locales) ? locales.filter((p) => p && typeof p === "object") : [];
  const fillers = packs.flatMap((p) => asPatternArray(p.fillerPatterns));
  const affirmatives = packs.flatMap((p) => asPatternArray(p.affirmativePatterns));
  const negatives = packs.flatMap((p) => asPatternArray(p.negativePatterns));
  const exactNegatives = packs.flatMap((p) => asPatternArray(p.exactNegativePatterns));
  const categoryEntries = packs.flatMap((p) => asCategoryEntries(p.categoryPatterns));
  const piiPatterns = [...asPatternArray(universalPiiPatterns), ...packs.flatMap((p) => asPatternArray(p.piiPatterns))];

  function normalizeFact(text) {
    return String(text ?? "").trim().replace(/\s+/g, " ");
  }

  return {
    normalizeFact,
    normalizeCategory: (value) => normalizeCategory(value, null),

    isSkippable(text) {
      const compact = normalizeFact(text);
      if (compact.replace(/\s+/g, "").length < minUtteranceChars) return true;
      return fillers.some((re) => re.test(compact));
    },

    isAffirmative(text) {
      const clean = String(text ?? "").trim();
      return affirmatives.some((re) => re.test(clean));
    },

    isNegative(text) {
      const clean = String(text ?? "").trim();
      return negatives.some((re) => re.test(clean));
    },

    isExactNegative(text) {
      const clean = String(text ?? "").trim();
      return exactNegatives.some((re) => re.test(clean));
    },

    isSafeFact(text) {
      const clean = normalizeFact(text);
      if (clean.length < minFactLength || clean.length > maxFactLength) return false;
      return !piiPatterns.some((re) => re.test(clean));
    },

    classifyCategory(text) {
      const clean = String(text ?? "").trim();
      if (!clean) return DEFAULT_CATEGORY;
      for (const [category, pattern] of categoryEntries) {
        if (pattern.test(clean)) return category;
      }
      return DEFAULT_CATEGORY;
    },
  };
}
