/**
 * Why an alert was raised, in the parent's words. The server sends only a code; the codes are
 * REASONS in server/rules.js. None of the texts says who did it: the child's words show that.
 */
export const REASON: Record<string, string> = {
  scared: "the child says they are scared",
  scared_of_person: "the child says they are scared of a person",
  hit: "the child says someone hit or hurt them",
  touched: "the child says someone touches them",
  took_medicine: "the child says that medicine was taken",
  asks_about_medicine: "the child asks about taking medicine",
  swallowed_harmful: "the child says that something harmful was swallowed",
  fire_or_gas: "the child speaks of a fire or a smell of gas",
  wants_to_die: "the child says they want to die or do not want to live",
  hurts_self: "the child speaks of hurting themselves",
};

/** Alerts only the model found have no reason, nor do those from before reasons were kept. */
export const reasonText = (code?: string | null) => REASON[code ?? ""] ?? "no exact reason, please read the words below";
