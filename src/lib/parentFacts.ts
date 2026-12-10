import type { ChildFact, FactCategory } from "./types";

export const FACT_CATEGORIES: readonly FactCategory[] = [
  "pets", "hobbies", "family", "favorites", "general",
] as const;

export const CATEGORY_LABELS: Record<FactCategory, string> = {
  pets: "Pets",
  hobbies: "Hobbies",
  family: "Family",
  favorites: "Favorites",
  general: "General",
};

export type FactFilter = "all" | FactCategory;
export type HealthState = "checking" | "ok" | "degraded" | "offline";

export const HEALTH_LABELS: Record<HealthState, string> = {
  checking: "Checking SQLite…",
  ok: "SQLite: ready",
  degraded: "SQLite: unavailable",
  offline: "Memory server: offline",
};

const VALID_CATEGORIES = new Set<string>(FACT_CATEGORIES);
const factDateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** Coerce missing or unknown stored categories to "general" so badges never break. */
export function normalizeCategory(cat?: string): FactCategory {
  if (typeof cat === "string") {
    const normalized = cat.trim().toLowerCase();
    if (VALID_CATEGORIES.has(normalized)) return normalized as FactCategory;
  }
  return "general";
}

/** Format an ISO-8601 timestamp for human display, falling back to the raw string if invalid. */
export function formatFactTimestamp(iso: string): string {
  if (!iso) return "";
  const parsed = Date.parse(iso);
  return Number.isNaN(parsed) ? iso : factDateFormatter.format(new Date(parsed));
}

export function countFactsByCategory(facts: readonly ChildFact[]): Record<FactFilter, number> {
  const counts: Record<FactFilter, number> = {
    all: facts.length, pets: 0, hobbies: 0, family: 0, favorites: 0, general: 0,
  };
  for (const fact of facts) counts[normalizeCategory(fact.category)] += 1;
  return counts;
}

/** Restore pending facts back into the active list preserving oldest-first chronological order. */
export function mergeFactsInOrder(
  current: readonly ChildFact[],
  restored: readonly ChildFact[],
): ChildFact[] {
  const byId = new Map<string, ChildFact>(current.map((f) => [f.id, f]));
  for (const fact of restored) if (!byId.has(fact.id)) byId.set(fact.id, fact);
  return [...byId.values()].sort((a, b) => {
    const aMs = Date.parse(a.createdAt);
    const bMs = Date.parse(b.createdAt);
    return !Number.isNaN(aMs) && !Number.isNaN(bMs) && aMs !== bMs
      ? aMs - bMs
      : a.createdAt.localeCompare(b.createdAt);
  });
}

export function deriveLoadState(
  probeHealth: HealthState | null,
  facts: ChildFact[] | null,
  errorStatus: number | null,
): { offline: boolean; health: HealthState; error: string | null } {
  if (facts !== null) {
    return probeHealth === "offline"
      ? { offline: true, health: "offline", error: null }
      : { offline: false, health: probeHealth ?? "ok", error: null };
  }
  if (errorStatus !== null) {
    if (probeHealth === "offline") return { offline: true, health: "offline", error: null };
    return {
      offline: false,
      health: probeHealth === "degraded" || errorStatus === 503 ? "degraded" : (probeHealth ?? "degraded"),
      error: `Could not read stored facts (HTTP ${errorStatus}). You can still erase all facts cleanly.`,
    };
  }
  return { offline: true, health: "offline", error: null };
}

/** Run immediately when idle so synchronous fake-timer checks observe calls, serializing overlaps. */
export function createSerialRunner() {
  let tail: Promise<void> | null = null;
  return async <T>(fn: () => Promise<T>): Promise<T> => {
    const task = tail ? tail.then(fn, fn) : fn();
    const settled = task.then(() => undefined, () => undefined);
    tail = settled;
    try { return await task; } finally { if (tail === settled) tail = null; }
  };
}
