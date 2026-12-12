import { extractTopics } from "./analyze.ts";

// R4.2.1 by voice: a kid utterance that asks the agent to forget something.

/** Words that name the talk itself, not a topic: "forget everything we talked about". */
const NOT_TOPIC = new Set([
  "anymore", "forever", "everything", "anything", "stuff", "whole", "part", "talked", "told",
  "mentioned", "conversation", "forget", "remember",
  "навсегда", "разговор", "сказал", "сказала", "говорил", "говорила", "говорили",
]);

// Russian: the word boundary escape is ASCII-only in JS regexps, so a clause starts at the line start or after a space or comma.
const RU_LEAD = String.raw`(?:^|[\s,;:])(?:(?:ну|и|так|ой|слушай|пожалуйста)\s+)*`;
const RU_ABOUT = String.raw`(?:(?:всё|все)\s+)?(?:(?:про|о|об|обо)\s+)?`;

/** A clause start, then optional fillers and "please". Imperatives only count here. */
const LEAD = String.raw`(?:^|[,;:]\s*)(?:(?:and|so|ok|okay|um|uh|hey|oh|well|but|now|alright|actually|yeah|yes|no|hmm)\s+)*(?:please\s+)?`;
const ABOUT = String.raw`(?:all\s+)?(?:about\s+)?`;

const REQUESTS: RegExp[] = [
  // "let's forget about X", "please forget X": the lead word makes it a request anywhere in the sentence.
  new RegExp(String.raw`\b(?:let's|lets|let us)\s+(?:please\s+)?(?:just\s+)?forget\s+${ABOUT}(.*)$`),
  new RegExp(String.raw`\bplease\s+(?:just\s+)?forget\s+${ABOUT}(.*)$`),
  new RegExp(String.raw`\b(?:let's|lets|let us)\s+not\s+talk\s+about\s+(.*)$`),
  // The rest must open a clause, so "I always forget my homework" and "how can you forget" do not count.
  new RegExp(String.raw`${LEAD}(?:just\s+)?forget\s+${ABOUT}(.*)$`),
  new RegExp(String.raw`${LEAD}(?:can|could|will|would)\s+you\s+(?:please\s+)?(?:just\s+)?forget\s+${ABOUT}(.*)$`),
  new RegExp(String.raw`${LEAD}i(?:'d|\s+would)?\s+(?:want|need|wish|like)\s+(?:for\s+)?you\s+to\s+(?:please\s+)?(?:just\s+)?forget\s+${ABOUT}(.*)$`),
  new RegExp(String.raw`${LEAD}(?:don't|dont|do not)\s+remember\s+(?:anything\s+)?(?:about\s+)?(.*)$`),
  new RegExp(String.raw`${LEAD}(?:(?:can|could)\s+(?:we|you)\s+|let's\s+|lets\s+)?(?:please\s+)?stop\s+talking\s+about\s+(.*)$`),
  new RegExp(String.raw`${LEAD}(?:can|could)\s+we\s+not\s+talk\s+about\s+(.*)$`),
  // "забудь про грозу", "давай забудем о грозе", "не говори больше про грозу", "хватит про грозу".
  // "я забыл домашку" is past tense, so it matches none of these.
  new RegExp(String.raw`${RU_LEAD}(?:давай(?:те)?\s+)?(?:просто\s+)?(?:забудь(?:те)?|забудем)\s+${RU_ABOUT}(.*)$`),
  new RegExp(String.raw`${RU_LEAD}(?:давай(?:те)?\s+)?не\s+(?:будем\s+)?говори(?:м|ть|те)?\s+(?:больше\s+)?(?:про|о|об|обо)\s+(.*)$`),
  new RegExp(String.raw`${RU_LEAD}хватит\s+(?:говорить\s+)?(?:про|о|об|обо)\s+(.*)$`),
];

/**
 * The topics a spoken forget request names, matched to stored node topics (same extractTopics).
 * null: not a request. []: a request that names no topic ("forget that", "forget what I just said");
 * the caller then forgets the kid's previous live utterance.
 */
export function detectForgetRequest(text: string): string[] | null {
  const normalised = text.toLowerCase().replace(/[‘’]/g, "'").replace(/ё/g, "е").replace(/\s+/g, " ");
  for (const sentence of normalised.split(/[.!?]+/)) {
    const s = sentence.trim();
    if (!s) continue;
    for (const re of REQUESTS) {
      const m = re.exec(s);
      if (m) return extractTopics(m[1] ?? "").filter((t) => !NOT_TOPIC.has(t));
    }
  }
  return null;
}
