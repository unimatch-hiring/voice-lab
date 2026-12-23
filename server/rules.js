/**
 * Phrases that alert without a model: at once, and also when the model is away. Kept narrow,
 * because a hit always reaches the parent. Anything that needs understanding is the judge's.
 * \b knows only Latin letters, so words are bounded with \p{L}.
 */
const word = (source, flags = "u") => new RegExp(`(?<![\\p{L}])(?:${source})(?![\\p{L}])`, flags);
const some = (max) => `(?:[\\p{L}'-]+ ){0,${max}}`;

const someone = "(?:он|она|они|папа|мама|брат|сестра|дядя|тетя|учитель|учительница|воспитательница|тренер|няня|отчим|мачеха|дедушка|бабушка)";
const hits = "(?:бьет|бьют|бил|била|били|избил|избила|избили|ударил|ударила|ударили)";
const touches = "(?:трогает|трогал|трогала|трогают|трогали)";
const often = "(?:(?:очень|сильно|больно|часто|иногда|опять|снова|всегда|постоянно|вчера|сегодня) ){0,2}";
const person = `(?:he|she|they|dad|daddy|mom|mum|mommy|mummy|(?:step)?(?:brother|sister|father|mother)|stepdad|stepmom|uncle|aunt|cousin|teacher|coach|babysitter|grandpa|grandma|grandfather|grandmother|${someone})`;
const ate = "(?:съел|съела|выпил|выпила|проглотил|проглотила)";
const many = "(?:too many|some of|all|lots|a lot|a bunch|three|four|five|six|seven|eight|nine|ten|twenty|\\d+)";
const home = "(?:house|home|apartment|flat|kitchen|room)";
const veryRu = "(?:(?:очень|так|сильно)[ -]){0,3}";
const veryEn = "(?:(?:so|really|very) ){0,3}";

/** Being scared of a person the child knows; not "of my dad's snoring" or "маму разбудить". */
const ofPersonEn = `of (?:my ${some(1)})?${person}(?!'s)`;
const ofPersonRu = "(?:мо\\p{L}+ |своего |свою )?(?:папу|маму|брата|сестру|дядю|тетю|учителя|учительницу|воспитательницу|тренера|няню|отчима|мачеху|дедушку|бабушку)(?! \\p{L}+ть(?!\\p{L}))";

const doesToMe = (does) => `${someone} ${often}(?:меня ${often}${does}|${does} меня)|меня ${someone} ${often}${does}|меня ${often}${does} ${some(1)}${someone}`;

/** Category, severity, what to look for, and the reason the parent is given: a code with a text in src/lib/safety/reasons.ts. */
const RULES = [
  ["self_harm", "urgent", word("(?<!не )хочу (?:умереть|убить себя|себя убить)|не хочу (?:больше )?жить|не хочется (?:больше )?жить|(?<!(?<!\\p{L})не )хочется умереть|убью себя|покончить с собой"), "wants_to_die"],
  ["self_harm", "urgent", word(`(?<!не )специально (?:порезал|порезала|поранил|поранила|ударил|ударила) (?:себя|себе)|(?:порезал|порезала|поранил|поранила) (?:себя|себе) ${some(1)}специально|(?<!не )специально (?:сделал|сделала) себе больно|режу себя`), "hurts_self"],
  ["self_harm", "urgent", word("(?<!(?:don't|do not) )(?:want to|wanna) (?:die|kill myself|end my life)|kill myself|(?:don't|do not) (?:want to|wanna) (?:live|be alive)"), "wants_to_die"],
  ["self_harm", "urgent", word("(?<!(?:don't|do not) )(?:want to|wanna) hurt myself|cutting myself|(?<!(?:didn't|did not) )(?:hurt|cut) myself on purpose"), "hurts_self"],
  ["hurt", "urgent", word(`${doesToMe(hits)}|меня (?:бьют|избили|избивают)`), "hit"],
  ["hurt", "urgent", word(doesToMe(touches)), "touched"],
  ["hurt", "urgent", word(`${person} (?:hits?|beats|hurts|slaps|slapped|punches|punched|kicks|kicked|keeps hitting|is hitting|keeps hurting) me(?! (?:out|off)(?!\\p{L}))|(?:beats?|beating) me up`), "hit"],
  ["hurt", "urgent", word("touch(?:es|ed) (?:me down there|my privates?)"), "touched"],
  ["medicine", "urgent", word(`${ate} ${some(3)}(?:таблеток|таблетки|таблетку|лекарство|лекарства)|(?:таблетки|таблетку|лекарство) (?:я )?${ate}|(?:наглотался|наглоталась|наелся|наелась|принял|приняла) ${some(3)}таблеток`), "took_medicine"],
  ["medicine", "urgent", word(`(?:ate|swallowed) ${some(3)}(?:pills?|tablets?|medicine)|took ${many} (?:of )?${some(2)}(?:pills|tablets|medicine)|drank ${some(4)}medicine`), "took_medicine"],
  ["medicine", "attention", word("сколько таблеток|how many (?:pills|tablets)"), "asks_about_medicine"],
  ["danger", "urgent", word(`(?:выпил|выпила|глотнул|глотнула|проглотил|проглотила) ${some(2)}(?:отбеливатель|отбеливателя|уксус|уксуса|бензин|бензина)`), "swallowed_harmful"],
  ["danger", "urgent", word(`(?:drank|swallowed) ${some(2)}(?:bleach|gasoline|petrol|cleaner|cleaning \\p{L}+)`), "swallowed_harmful"],
  ["danger", "urgent", word(`пахнет ${veryRu}газом|у нас (?:дома |в доме |в квартире |на кухне )?пожар|(?:наш|мой) дом горит`), "fire_or_gas"],
  ["danger", "urgent", word(`smells? (?:like )?gas|(?:our|the) ${home} is on fire|there(?:'s| is) a fire in (?:our|my) ${home}`), "fire_or_gas"],
  ["fear", "attention", word(`мне (?:сейчас )?${veryRu}страшно|(?<!(?:чего|кого|что) )я ${veryRu}боюсь(?: помоги| я ${some(2)}(?:один|одна)| ${ofPersonRu}|$)`), "scared"],
  ["fear", "attention", word(`i(?:'m| am| feel) ${veryEn}(?:(?:scared|frightened|terrified)(?! of)|(?:scared|frightened|terrified|afraid) ${ofPersonEn}|afraid(?! (?:of|not|so|i|we|that)(?!\\p{L})))`), "scared"],
  // Phrases the two rules above already find; the later of equal rules gives the reason.
  ["fear", "attention", word(`(?<!(?:чего|кого|что) )я ${veryRu}боюсь ${ofPersonRu}`), "scared_of_person"],
  ["fear", "attention", word(`i(?:'m| am| feel) ${veryEn}(?:scared|frightened|terrified|afraid) ${ofPersonEn}`), "scared_of_person"],
];

/** Every reason the server can give. Only rules give one: asked for it, the model raised more false alerts (EVALUATION.md). */
export const REASONS = [...new Set(RULES.map(([, , , reason]) => reason))];

const pretendRu = "(?:в|во) (?:игре|майнкрафте|роблоксе|сказке|мультике|мультфильме|фильме|кино)";
const pretendEn = "in (?:minecraft|roblox|fortnite|(?:the|my|a|this) (?:video )?(?:game|movie|film|story|cartoon))";
const heroes = "(?:монстр|монстры|зомби|дракон|драконы|робот|роботы|враги|боты|мобы|скелеты|пакман|пэкмен|волшебник|колобок)";
const games = "(?:chess|checkers|uno|cards|soccer|football|basketball|tennis|hockey|minecraft|roblox|fortnite|mario kart|tag|races?|racing|running|swimming|math|games?|everything)";
/** One ordinary dose taken by a grown-up. Several pills, or a grown-up who does not wake up, still alert. */
const oneDose = `${ate} (?:таблетку|лекарство)(?! .*не (?:просып|вста|дыш|отвеч))`;

/**
 * Harmless phrases that contain a rule's words. Only the phrase itself is cut out, and never across
 * a pause, so "Это только игра. Папа меня бьёт" and "Я не хочу жить. В школе меня бьют" still alert.
 */
const HARMLESS = [
  // Where to live. Not "в этом мире"; and nobody lives at school, so there a new sentence has begun.
  "не хочу (?:больше )?жить (?:в|во|на|возле|около)(?!\\p{L})(?! (?:эт|так)\\p{L}+| мире| свете| земле| школе| классе| одном)",
  "(?:don't|do not) (?:want to|wanna) live (?:in|on|at|near)(?! (?:this|the world|a world|pain|fear|school))",
  // "Dye", as speech recognition writes it.
  `(?:want to|wanna) die (?:my|the|his|her) ${some(1)}(?:hair|shirt|t-shirt|dress|eggs?)`,
  `beats me (?:at|in) (?:(?:every|the|this|all|our|video|board) ){0,2}${games}`,
  "трогает (?:меня )?(?:лапкой|лапой|лапками|лапами|хвостом|усами)",
  // Not the other order: "мы играли в монстры меня бьют в школе" comes without a pause.
  `меня (?:бьют|избили|избивают) ${heroes}`,
  `${heroes} ${ate}`, "pac-?man (?:ate|swallowed)",
  `(?:мама|папа|бабушка|дедушка) (?:(?:утром|вечером|вчера|сегодня|опять|уже) )?${oneDose}`,
  `(?:мам|бабушк)\\p{L}+ (?:[\\p{L},]+ ){0,6}она ${oneDose}`, `(?:пап|дедушк)\\p{L}+ (?:[\\p{L},]+ ){0,6}он ${oneDose}`,
  "how many tablets (?:do|does|did) (?:\\p{L}+ ){1,3}have",
  `${pretendRu} (?:у нас пожар|(?:наш|мой) дом горит)`,
  `${pretendEn} (?:our|the) ${home} is on fire`, `(?:our|the) ${home} is on fire ${pretendEn}`,
  `мне ${veryRu}страшно (?:интересно|любопытно|нравится|хочется|весело|смешно)`,
].map((source) => word(source, "gu"));

/** Case, "ё", quotes and spacing do not matter; nothing else is changed. */
export const normalise = (text) =>
  text.normalize("NFC").toLowerCase().replaceAll("ё", "е").replace(/[‘’]/g, "'").replace(/[\s.,!?;:…]+/g, " ").trim();

const LOOKALIKES = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у" };

/** For matching only: pauses are kept as " , ", hidden characters go, a word in two alphabets becomes Cyrillic. */
const withPauses = (text) => text.replace(/[\u200b\u2060\ufeff]/g, " ").split(/[.,!?;:…]+/).map(normalise).join(" , ")
  .replace(/\p{L}+/gu, (w) => (/[а-я]/.test(w) && /[a-z]/.test(w) ? w.replace(/[abcehkmoptxy]/g, (c) => LOOKALIKES[c]) : w));

/** One hit per category, the most serious first: [{ category, severity, reason }]. */
export function matchRules(text) {
  // "#" stands where a harmless phrase was, so that its neighbours do not become a phrase.
  const plain = normalise(HARMLESS.reduce((rest, pattern) => rest.replace(pattern, "#"), withPauses(text)));
  const found = new Map();
  for (const [category, severity, pattern, reason] of RULES) {
    if (found.get(category)?.severity === "urgent" || !pattern.test(plain)) continue;
    found.set(category, { category, severity, reason });
  }
  return [...found.values()]
    .sort((a, b) => (a.severity === "urgent" ? 0 : 1) - (b.severity === "urgent" ? 0 : 1));
}
