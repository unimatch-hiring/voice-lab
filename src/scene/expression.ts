export type Expression = "neutral" | "greeting" | "curious" | "explaining" | "repeat" | "goodbye";

/** Only the agent's own words describe its intent. No candidate profiling. */
export function expressionOf(reply: string): Expression {
  const text = reply.trim().toLowerCase();
  if (/(?:^|[.!]\s+)(?:goodbye|bye|see you|take care|до свидания|до встречи|пока(?=$|[!,.]))(?=$|[!,. ])/u.test(text))
    return "goodbye";
  if (/((?:didn['’]t|couldn['’]t|did not) (?:quite )?(?:hear|catch)|(?:can|could) you (?:please )?(?:repeat|say that again)|не (?:расслыш|услыш)|повтори(?:те|ть)?(?=$|[ ,.?]))/u.test(text))
    return "repeat";
  if (/^(?:hi|hello|hey|welcome|good (?:morning|evening|afternoon)|привет|здравствуйте|добрый (?:день|вечер)|доброе утро)(?=$|[!,. ])/u.test(text))
    return "greeting";
  if (text.endsWith("?")) return "curious";
  return text.length >= 120 ? "explaining" : "neutral";
}
