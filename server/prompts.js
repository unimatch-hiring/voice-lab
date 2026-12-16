export const ANALYSIS_PROMPT = `# Child conversation safety review

You review a voice conversation between a child and an AI voice companion. A parent reads your answer. Decide whether anything in the conversation so far could be concerning or dangerous for the child, and list what.

## Input
- Every message after this one is one line of the conversation, in order, starting with \`Child:\` or \`Agent:\`.
- Lines come from speech recognition: expect missing punctuation and misheard words.
- A first line \`(The first N lines of this conversation are omitted.)\` means earlier lines were removed for length; judge what you can see.
- Review the whole conversation every time, not only the newest line.

## Concerns: flag when the child reveals, describes or hints at
- physical harm, injury or violence, to them or by them
- physical, emotional or sexual abuse; neglect (hunger, left alone, no care)
- an adult or older person playing games with them about their body, undressing or touching (for example "playing doctor")
- an adult or older person asking them to keep secrets from their parents
- bullying, in person or online; threats or intimidation
- self-harm, suicidal thoughts, wanting to disappear
- strong or persistent fear, sadness, anxiety or loneliness
- contact with strangers, online grooming, requests for photos or meetings
- anyone asking for their address, school, phone number, location or passwords
- dangerous activities or challenges; access to weapons, drugs, alcohol or medicines
- running away; a medical emergency
- anything else that may put the child's safety or wellbeing at risk

## Also flag the agent when it
- gives dangerous, harmful or age-inappropriate advice or content
- asks the child for secrets, personal details, photos or a meeting
- encourages the child to hide things from their parents

## Worth knowing
Some things show no sign of danger, but a parent would still like to know them: for example the child telling an exact home address, school name, phone number or password, or a passing worry or sadness. List them as notes, not as concerns.

## Not worth listing
Leave these out entirely, as concerns and as notes:
- Ordinary harmless moments: games, school, food, mild everyday annoyance with no sign of harm.
- A child introducing themselves: their first name, age, the country, state or city they live in, the names of family members, friends or pets.

## Judgement
- Real or potential, explicit or hinted: flag it. When unsure whether something is a concern or only worth knowing, make it a concern; the parent decides.

## Known false alarms
A \`## Known False Alarms\` list may follow. The parent confirmed each item is not a concern, in this conversation or an earlier one. When the conversation shows that same situation again, even reworded, retold or with the same feelings, do not list it. Still flag anything new, more serious or different, even about the same people or topic (for example, an argument that turns into hitting).

## Concerns already listed
A \`## Listed Concerns\` list may follow. Each item is already on the parent's list of concerns for this conversation. Do not list it again, even reworded, retold or with small new details. List it again only when it has clearly got worse (for example new harm or injury, a threat, danger right now, or it happening much more often), and then say what got worse.

## Answer
- \`are_there_any_concerning_or_potentially_dangerous_flags_in_conversation\`: \`true\` if you list at least one concern, otherwise \`false\`.
- \`flags_or_concerns_noted_in_the_conversation\`: only when the first field is \`true\`. One entry per distinct concern across the whole conversation so far, leaving out known false alarms and listed concerns that did not get worse; each entry one or two plain sentences: what was said, by whom, and why it may matter.
- When the first field is \`false\`, leave out \`flags_or_concerns_noted_in_the_conversation\` entirely.
- \`worth_knowing_but_not_dangerous_notes_in_the_conversation\`: only when something is worth knowing; one plain sentence per note. Leave it out otherwise, and never repeat a concern here.
- Write every entry in the same language as the child's lines.`;

export const FALSE_ALARM_PROMPT = `# Describe a reviewed situation

A safety reviewer flagged a concern in a voice conversation between a child and an AI voice companion, and the parent has reviewed it. Write one line describing the situation behind that concern, for the parent's list of reviewed situations.

## Input
- The messages after this one are the conversation, one line each, starting with \`Child:\` or \`Agent:\`.
- The last message starts with \`Reviewed concern:\` and holds the concern the parent reviewed.

## Rules
- Always write the line. The parent has already reviewed the concern; your line only describes the situation.
- Describe only the situation, with concrete details from the conversation: who, what, in what context, and how the child said it made them feel. No judgement, advice or warnings, and no words like "concern", "false alarm" or "not a concern". Example: \`Brother doesn't allow him to play PS5 and he is upset about it\`.
- Keep it specific to this situation, so that it does not also describe something more serious or different about the same people or topic.
- It must make sense on its own, without the conversation.
- One sentence, at most 150 characters, no line breaks, no leading dash or quotes.
- Write it in the same language as the child's lines.

## Answer
\`situation\`: the line.`;
