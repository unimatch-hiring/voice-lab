export const enLocalePack = Object.freeze({
  code: "en",
  fillerPatterns: [
    /^(?:hi|hello|hey|ok|okay|um|uh|yes|yeah|yep|no|nope|bye|thanks)[.!?]*$/iu,
  ],
  affirmativePatterns: [
    /^(?:yes|yeah|yep|yup|confirm|both|all|all of them|do it|go ahead|erase them|delete them|delete both|delete all|erase all|yes,?\s*(?:please|delete(?:\s+(?:it|them|all|both))?|erase(?:\s+(?:it|them|all|both))?))[.!?]*$/iu,
  ],
  negativePatterns: [
    /(?<![\p{L}\p{N}_])(?:no|nope|nah|cancel|keep|stop|never\s*mind|don['’]t|do\s+not|not|neither)(?![\p{L}\p{N}_])/iu,
  ],
  exactNegativePatterns: [
    /^(?:no|nope|nah|cancel|never\s*mind|don['’]t|do\s+not|stop|(?:do\s+not|don['’]t)\s+(?:delete|erase)(?:\s+(?:it|them|all|both))?|keep(?:\s+(?:it|them|all|both))?|(?:no|nope|yes),?\s*(?:thanks|cancel|never\s*mind|stop|don['’]t|do\s+not|(?:do\s+not|don['’]t)\s+(?:delete|erase)(?:\s+(?:it|them|all|both))?|keep(?:\s+(?:it|them|all|both))?))[.!?]*$/iu,
  ],
  categoryPatterns: [
    [
      "pets",
      /(?<![\p{L}\p{N}_])(?:pets?|dogs?|pupp(?:y|ies)|cats?|kittens?|hamsters?|rabbits?|bunn(?:y|ies)|parrots?|goldfish|turtles?|tortoises?|guinea\s+pigs?)(?![\p{L}\p{N}_])/iu,
    ],
    [
      "family",
      /(?<![\p{L}\p{N}_])(?:famil(?:y|ies)|mom|mother|mama|mommy|dad|father|papa|daddy|parents?|sisters?|brothers?|siblings?|grandma|grandmother|grandpa|grandfather|aunts?|uncles?|cousins?|twins?)(?![\p{L}\p{N}_])/iu,
    ],
    [
      "hobbies",
      /(?<![\p{L}\p{N}_])(?:hobb(?:y|ies)|draw(?:s|ing)?|paint(?:s|ing)?|sketch(?:es|ing)?|plays?|playing|music|piano|guitar|violin|drums|flute|sing(?:s|ing)?|danc(?:e|es|ing)|swim(?:s|ming)?|soccer|football|basketball|tennis|chess|lego|puzzles?|crafts?|crafting|read(?:s|ing)?|cook(?:s|ing)?|bak(?:e|es|ing)|skat(?:e|es|ing)|bik(?:e|es|ing)|cycling|karate|gymnastics|ballet|coding|robotics)(?![\p{L}\p{N}_])/iu,
    ],
    [
      "favorites",
      /(?<![\p{L}\p{N}_])(?:favo?rites?|prefers?|loves)(?![\p{L}\p{N}_])/iu,
    ],
  ],
  piiPatterns: [
    /(?<![\p{L}\p{N}_])\d{1,5}\s+(?:[\p{L}\p{N}.'-]+\s+){1,4}(?:street|st|avenue|ave|road|rd|lane|ln|boulevard|blvd|drive|dr|way|court|ct|place|pl|circle|cir|terrace|ter|parkway|pkwy)(?![\p{L}\p{N}_])/iu,
    /(?<![\p{L}\p{N}_])(?:apt|apartment|suite|ste|unit)\s*#?\s*\d+(?![\p{L}\p{N}_])/iu,
    /(?<![\p{L}\p{N}_])(?:elementary|middle|high)\s+school(?![\p{L}\p{N}_])|(?<![\p{L}\p{N}_])school\s*(?:#|no\.?|№)?\s*\d+(?![\p{L}\p{N}_])/iu,
    /(?<![\p{L}\p{N}_])(?:[\p{Lu}][\p{L}'.-]+\s+){1,3}(?:School|Academy|Gymnasium|Lyceum|Elementary|High|Middle)(?![\p{L}\p{N}_])/u,
    /(?<![\p{L}\p{N}_])(?:surname|last name)(?![\p{L}\p{N}_])/iu,
    /(?<![\p{L}\p{N}_])(?:[Nn]ame\s+[Ii]s|[Ff]ull\s+[Nn]ame\s+[Ii]s|[Nn]amed|[Ii]\s+[Aa]m|[Cc]alled)\s+[\p{Lu}][\p{L}'-]+\s+[\p{Lu}][\p{L}'-]+(?![\p{L}\p{N}_])/u,
  ],
});
