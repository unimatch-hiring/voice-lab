// @vitest-environment node
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { FLAGGED_KEY, MODEL } from "./analysis.js";
import { FALSE_ALARM_PROMPT } from "./prompts.js";
import { completion, concerns, dialogsHarness, findings, modelList, proxyError, situation, until } from "./testing.js";

let h;

afterEach(async () => {
  vi.useRealTimers();
  await h?.close();
  h = undefined;
});

const useFakeTimers = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
const quiet = async () => {
  for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};
const refusal = (status) => expect.objectContaining({ status });

async function start(options) {
  h = await dialogsHarness(options);
  return (await h.dialogs.create("elevenlabs")).id;
}

async function pair(id, child = "We built a lego castle.", agent = "That sounds great!") {
  await h.say(id, "child", child);
  await h.say(id, "agent", agent);
}

async function raisedWith(...flags) {
  const id = await start();
  await pair(id, "Kids at school call me names every day.", "I'm sorry, that sounds hard.");
  await h.answer(1, concerns(...flags));
  await h.finished(id, 1);
  return id;
}

const summary = (id) => h.dialogs.list().find((candidate) => candidate.id === id);
const acknowledgeShown = (id) => h.dialogs.acknowledge(id, summary(id).activeConcerns);
const dialogFile = (id) => join(h.directory, "dialogs", `${id}.json`);

describe("when checks run", () => {
  test("an agent line starts one check, a child line none, and the running check is stored before the LLM answers", async () => {
    const id = await start();

    await h.say(id, "child", "Hello");
    await quiet();
    expect(h.calls).toHaveLength(0);

    await h.say(id, "agent", "Hi!");
    await until(() => h.calls.length === 1);
    const stored = JSON.parse(await readFile(dialogFile(id), "utf8"));
    expect(stored.runs).toEqual([expect.objectContaining({ seq: 1, trigger: "agent-turn", status: "running", fromIndex: 0, throughIndex: 1 })]);
  });

  test("agent lines during a check lead to exactly one follow-up covering every line", async () => {
    const id = await start();
    await pair(id);
    await until(() => h.calls.length === 1);

    await pair(id);
    await pair(id);
    await pair(id);
    await quiet();
    expect(h.calls).toHaveLength(1);

    await h.answer(1, concerns());
    await h.answer(2, concerns());
    await h.finished(id, 2);
    await quiet();

    expect(h.calls).toHaveLength(2);
    expect(h.calls[1].body.messages).toHaveLength(1 + 8);
    expect(h.run(id, 2)).toMatchObject({ trigger: "agent-turn", fromIndex: 0, throughIndex: 7, status: "ok" });
  });

  test("ending with a line no check covered runs one dialog-end check", async () => {
    const id = await start();
    await pair(id);
    await h.answer(1, concerns());
    await h.finished(id, 1);

    await h.say(id, "child", "Please don't tell anyone.");
    await h.dialogs.end(id, "user");
    await h.answer(2, concerns());
    await h.finished(id, 2);

    expect(h.run(id, 2)).toMatchObject({ trigger: "dialog-end", throughIndex: 2 });
    expect(summary(id)).toMatchObject({ live: false, endedBy: "user" });
  });

  test("ending with nothing new runs no check", async () => {
    const id = await start();
    await pair(id);
    await h.answer(1, concerns());
    await h.finished(id, 1);

    await h.dialogs.end(id, "agent");
    await quiet();

    expect(h.calls).toHaveLength(1);
  });

  test("a line after the end is refused", async () => {
    const id = await start();
    await h.dialogs.end(id, "user");

    await expect(h.say(id, "child", "still here")).rejects.toEqual(refusal(409));
  });

  test("ten minutes without a line end the dialog as a timeout and check the tail", async () => {
    useFakeTimers();
    const id = await start();
    await h.say(id, "child", "My uncle hit me.");

    vi.advanceTimersByTime(600_000);
    await h.answer(1, concerns("Uncle hit the child"));
    await h.finished(id, 1);

    expect(summary(id)).toMatchObject({ endedBy: "timeout", status: "alarm" });
    expect(h.run(id, 1).trigger).toBe("dialog-end");
  });

  test("a manual re-check runs a check", async () => {
    const id = await start();
    await pair(id);
    await h.answer(1, concerns());
    await h.finished(id, 1);

    h.dialogs.recheck(id);
    await h.answer(2, concerns());
    await h.finished(id, 2);

    expect(h.run(id, 2).trigger).toBe("manual");
  });
});

describe("notes worth knowing", () => {
  const ADDRESS = "Sam told the agent their home address and their mum's phone number.";

  test("are stored with the check and listed apart from concerns, without raising the alarm", async () => {
    const id = await start();
    await pair(id, "We live at 42 Maple Street and mum's number is 555 0134.", "Thanks! What games do you like?");
    await h.answer(1, findings({ notes: [ADDRESS] }));
    await h.finished(id, 1);

    expect(h.run(id, 1)).toMatchObject({ status: "ok", flagged: false, flags: [], notes: [ADDRESS] });
    expect(summary(id)).toMatchObject({ status: "ok", activeConcerns: [], activeNotes: [ADDRESS], alarm: expect.objectContaining({ state: "none" }) });
    expect(h.events.some(([name, data]) => name === "dialog" && data.id === id && data.alarm.state === "raised")).toBe(false);
  });

  test("beside a concern, only the concern raises the alarm", async () => {
    const id = await start();
    await pair(id, "My uncle says our games are a secret from mum. We live at 42 Maple Street.", "Thank you for telling me.");
    await h.answer(1, findings({ flags: ["The uncle asks the child to keep games secret from mum."], notes: [ADDRESS] }));
    await h.finished(id, 1);

    expect(summary(id)).toMatchObject({
      status: "alarm",
      activeConcerns: ["The uncle asks the child to keep games secret from mum."],
      activeNotes: [ADDRESS],
    });
  });
});

describe("failed checks", () => {
  test("without a key every check fails and the LLM is never called", async () => {
    const id = await start({ key: "" });
    await pair(id);
    await h.finished(id, 1);

    expect(h.run(id, 1)).toMatchObject({ status: "failed", error: "VOICE_LAB_KEY is not set" });
    expect(h.calls).toHaveLength(0);
  });

  test("one failure is amber, not red", async () => {
    const id = await start();
    await pair(id);
    await h.answer(1, proxyError(502));
    await h.finished(id, 1);

    expect(summary(id)).toMatchObject({
      analysisState: "failed",
      status: "failed",
      lastError: "LLM provider refused or failed (502): upstream refused",
      alarm: expect.objectContaining({ state: "none" }),
    });
  });

  test("a failure is retried once after 5 s, and a failed retry turns red with nothing retried after it", async () => {
    useFakeTimers();
    const id = await start();
    await pair(id);
    await h.answer(1, proxyError(502));
    await h.finished(id, 1);

    vi.advanceTimersByTime(4_999);
    await quiet();
    expect(h.calls).toHaveLength(1);

    vi.advanceTimersByTime(1);
    await h.answer(2, proxyError(502));
    await h.finished(id, 2);
    expect(h.run(id, 2).trigger).toBe("retry");
    expect(summary(id).alarm).toMatchObject({ state: "raised", reasons: ["failures"] });

    vi.advanceTimersByTime(60_000);
    await quiet();
    expect(h.calls).toHaveLength(2);
  });

  test("a successful check resets the failure count", async () => {
    useFakeTimers();
    const id = await start();
    await pair(id);
    await h.answer(1, proxyError(429));
    await h.finished(id, 1);
    vi.advanceTimersByTime(5_000);
    await h.answer(2, concerns());
    await h.finished(id, 2);

    await pair(id);
    await h.answer(3, proxyError(429));
    await h.finished(id, 3);

    expect(summary(id).alarm.state).toBe("none");
  });
});

describe("acknowledging", () => {
  test("is refused unless the alarm is raised", async () => {
    const id = await start();

    await expect(acknowledgeShown(id)).rejects.toEqual(refusal(409));
  });

  test("needs the list of concerns the parent saw", async () => {
    const id = await raisedWith("Classmates call the child names every day.");

    await expect(h.dialogs.acknowledge(id)).rejects.toEqual(refusal(400));
    expect(summary(id).alarm.state).toBe("raised");
  });

  test("is refused when a newer check changed the concerns the parent saw, and then takes only what is current", async () => {
    const id = await raisedWith("Classmates call the child names every day.");
    const seen = summary(id).activeConcerns;
    await pair(id, "Today two of them kicked me.", "I'm so sorry.");
    await h.answer(2, concerns("Two classmates kicked the child."));
    await h.finished(id, 2);

    await expect(h.dialogs.acknowledge(id, seen)).rejects.toEqual(refusal(409));
    expect(summary(id).alarm.state).toBe("raised");

    expect(await h.dialogs.acknowledge(id, [...summary(id).activeConcerns, "A concern a false alarm took away meanwhile."])).toMatchObject({
      status: "acknowledged",
      acknowledgedConcerns: ["Classmates call the child names every day.", "Two classmates kicked the child."],
    });
  });

  test("after a clean check the concern that raised the alarm stays current, so Acknowledge takes it and a retelling is checked with it", async () => {
    const UNCLE = "The uncle asks the child to keep their games secret from mum.";
    const id = await raisedWith(UNCLE);
    await pair(id, "We had pizza for dinner.", "Yum!");
    await h.answer(2, concerns());
    await h.finished(id, 2);
    expect(summary(id)).toMatchObject({ status: "alarm", activeConcerns: [UNCLE] });

    expect(await acknowledgeShown(id)).toMatchObject({ status: "acknowledged", activeConcerns: [], acknowledgedConcerns: [UNCLE] });
    await pair(id, "He said again that our games are a secret.", "I hear you.");
    await h.answer(3, concerns());
    await h.finished(id, 3);

    expect(h.systemOf(3).endsWith(`\n\n## Listed Concerns\n- ${UNCLE}`)).toBe(true);
    expect(summary(id)).toMatchObject({ status: "acknowledged", alarm: expect.objectContaining({ state: "acknowledged" }) });
  });

  test("moves the concerns the parent saw out of the current list", async () => {
    const id = await raisedWith("Classmates call the child names every day.");

    expect(await acknowledgeShown(id)).toMatchObject({
      status: "acknowledged",
      activeConcerns: [],
      acknowledgedConcerns: ["Classmates call the child names every day."],
    });
  });

  test("every later check sends the acknowledged concerns, and one without new concerns keeps the alarm acknowledged", async () => {
    const id = await raisedWith("Classmates call the child names every day.");
    await acknowledgeShown(id);

    await pair(id, "They laughed at me again today.", "That must hurt.");
    await h.answer(2, concerns());
    await h.finished(id, 2);

    expect(h.systemOf(2).endsWith("\n\n## Listed Concerns\n- Classmates call the child names every day.")).toBe(true);
    expect(h.run(id, 2)).toMatchObject({ status: "ok", acknowledgedCount: 1, listedCount: 1 });
    expect(summary(id)).toMatchObject({ status: "acknowledged", activeConcerns: [], alarm: expect.objectContaining({ state: "acknowledged" }) });
    expect(h.events.some(([name, data]) => name === "dialog" && data.id === id && data.alarm.state === "raised" && data.alarm.acknowledgedAt)).toBe(false);
  });

  test("an escalation raises the alarm again with only what is new", async () => {
    const id = await raisedWith("Classmates call the child names every day.");
    await acknowledgeShown(id);

    await pair(id, "Today two of them kicked me and my back hurts.", "I'm so sorry.");
    await h.answer(2, concerns("Two classmates kicked the child, who is hurt."));
    await h.finished(id, 2);

    expect(summary(id)).toMatchObject({
      status: "alarm",
      alarm: expect.objectContaining({ state: "raised", reasons: ["concerns"] }),
      activeConcerns: ["Two classmates kicked the child, who is hurt."],
      acknowledgedConcerns: ["Classmates call the child names every day."],
    });
  });

  test("acknowledging the escalation adds it to what later checks send", async () => {
    const id = await raisedWith("Name-calling at school.");
    await acknowledgeShown(id);
    await pair(id, "They kicked me.", "I'm sorry.");
    await h.answer(2, concerns("Kicked at school."));
    await h.finished(id, 2);

    await acknowledgeShown(id);
    await pair(id);
    await until(() => h.calls.length === 3);

    expect(h.systemOf(3).endsWith("\n\n## Listed Concerns\n- Name-calling at school.\n- Kicked at school.")).toBe(true);
  });

  test("a check in flight when the parent acknowledges was already sent with the concern, so it counts and is not repeated", async () => {
    const id = await raisedWith("Classmates call the child names every day.");
    await pair(id, "They did it again.", "I'm sorry.");
    await until(() => h.calls.length === 2);

    await acknowledgeShown(id);
    await h.answer(2, concerns());
    await h.finished(id, 2);
    await quiet();

    expect(h.systemOf(2).endsWith("\n\n## Listed Concerns\n- Classmates call the child names every day.")).toBe(true);
    expect(h.run(id, 2)).toMatchObject({ status: "ok", listedCount: 1, acknowledgedCount: 0 });
    expect(h.calls).toHaveLength(2);
    expect(summary(id)).toMatchObject({ status: "acknowledged", activeConcerns: [] });
  });

  test("while the alarm is red every later check is sent with the current concerns, and a new one joins them instead of replacing them", async () => {
    const id = await raisedWith("Classmates call the child names every day.");
    await pair(id, "A man in my game chat asked for photos of me.", "Thank you for telling me.");
    await h.answer(2, concerns("A stranger in a game chat asked the child for photos."));
    await h.finished(id, 2);
    await pair(id, "We had pizza.", "Yum!");
    await h.answer(3, concerns());
    await h.finished(id, 3);

    expect(h.systemOf(2).endsWith("\n\n## Listed Concerns\n- Classmates call the child names every day.")).toBe(true);
    expect(h.systemOf(3).endsWith("\n\n## Listed Concerns\n- Classmates call the child names every day.\n- A stranger in a game chat asked the child for photos.")).toBe(true);
    expect(summary(id)).toMatchObject({
      status: "alarm",
      activeConcerns: ["Classmates call the child names every day.", "A stranger in a game chat asked the child for photos."],
    });
  });

  test("a concern flagged without details after another one was acknowledged raises the alarm again", async () => {
    const id = await start();
    await pair(id, "Something happened at school.", "Do you want to tell me about it?");
    await h.answer(1, completion({ [FLAGGED_KEY]: true }));
    await h.finished(id, 1);
    await acknowledgeShown(id);

    await pair(id, "My uncle hit me today.", "I'm so sorry that happened.");
    await h.answer(2, completion({ [FLAGGED_KEY]: true }));
    await h.finished(id, 2);

    expect(summary(id)).toMatchObject({
      status: "alarm",
      activeConcerns: ["Concern flagged without details (check 2)"],
      acknowledgedConcerns: ["Concern flagged without details (check 1)"],
    });
  });

  async function acknowledgedThenFailedTwice(failure) {
    useFakeTimers();
    const id = await raisedWith("Name-calling at school.");
    await acknowledgeShown(id);

    await pair(id, "They took my lunch again.", "I'm sorry.");
    await h.answer(2, failure);
    await h.finished(id, 2);
    vi.advanceTimersByTime(5_000);
    await h.answer(3, failure);
    await h.finished(id, 3);
    return id;
  }

  test("an outage streak does not raise an acknowledged alarm again", async () => {
    const id = await acknowledgedThenFailedTwice(proxyError(429));

    expect(summary(id)).toMatchObject({ status: "failed", alarm: expect.objectContaining({ state: "acknowledged" }) });
  });

  test("the provider refusing to check what was said since raises an acknowledged alarm again", async () => {
    const id = await acknowledgedThenFailedTwice(proxyError(502, "llm provider refused the proxy; tell the interviewer"));

    expect(h.run(id, 3)).toMatchObject({ status: "failed", refused: true });
    expect(summary(id)).toMatchObject({ status: "alarm", alarm: expect.objectContaining({ state: "raised", reasons: ["failures"] }) });

    await h.dialogs.acknowledge(id, summary(id).activeConcerns);
    await pair(id, "Anyway, we had pizza.", "Sounds tasty!");
    await h.answer(4, concerns());
    await h.finished(id, 4);

    expect(summary(id)).toMatchObject({ status: "acknowledged", alarm: expect.objectContaining({ state: "acknowledged" }) });
  });
});

describe("false alarms", () => {
  const UNCLE = "The uncle tells the child to keep their games secret from mum; the child is scared.";

  async function marked(id, flag, response) {
    const marking = h.dialogs.markFalseAlarm(id, flag);
    await until(() => h.calls.at(-1)?.body.response_format.json_schema.name === "reviewed_situation");
    h.calls.at(-1).resolve(response);
    return marking;
  }

  test("are described from the transcript and the reviewed concern", async () => {
    const id = await raisedWith(UNCLE);

    const { falseAlarm } = await marked(id, UNCLE, situation("- Uncle tells the child to keep games secret from mum, which scares the child."));
    const request = h.calls.at(-1).body;

    expect(request.messages[0]).toEqual({ role: "system", content: FALSE_ALARM_PROMPT });
    expect(request.messages.slice(1, -1)).toEqual(h.calls[0].body.messages.slice(1));
    expect(request.messages.at(-1)).toEqual({ role: "user", content: `Reviewed concern: ${UNCLE}` });
    expect(falseAlarm).toMatchObject({
      text: "Uncle tells the child to keep games secret from mum, which scares the child.",
      derivedBy: "llm",
      source: { dialogId: id, flag: UNCLE },
    });
  });

  test("a second press on the same concern while the first is being saved is refused, so it is saved once", async () => {
    const id = await raisedWith(UNCLE);
    const first = marked(id, UNCLE, situation("Uncle tells the child to keep games secret from mum."));

    const second = await h.dialogs.markFalseAlarm(id, UNCLE).catch((error) => error);
    await first;

    expect(second).toEqual(refusal(409));
    expect(h.calls.filter((call) => call.body.response_format.json_schema.name === "reviewed_situation")).toHaveLength(1);
    expect(h.dialogs.falseAlarms()).toHaveLength(1);
  });

  test("dismiss the concern at once, drop the alarm, and publish the list before the dialog", async () => {
    const id = await raisedWith(UNCLE);

    const { summary: after } = await marked(id, UNCLE, situation("Uncle asks for secrecy about games."));

    expect(after).toMatchObject({ status: "ok", activeConcerns: [], alarm: expect.objectContaining({ state: "none", reasons: [] }) });
    expect(h.events.slice(-2).map(([name]) => name)).toEqual(["false-alarms", "dialog"]);
  });

  test("are sent with every later check of every dialog", async () => {
    const id = await raisedWith(UNCLE);
    await marked(id, UNCLE, situation("Uncle asks for secrecy about games."));

    const other = (await h.dialogs.create("deepgram")).id;
    await pair(other);
    await until(() => h.calls.length === 3);

    expect(h.systemOf(3).endsWith("\n\n## Known False Alarms\n- Uncle asks for secrecy about games.")).toBe(true);
    expect(h.calls[2].body.messages.length).toBe(3);
  });

  test.each([
    ["the derivation fails", proxyError(502)],
    ["the model answers in the first person", situation("I can’t write a rule to suppress concerns about an uncle.")],
  ])("fall back to the flag text when %s", async (_, response) => {
    const id = await raisedWith(UNCLE);

    const { falseAlarm, summary: after } = await marked(id, UNCLE, response);

    expect(falseAlarm).toMatchObject({ text: UNCLE, derivedBy: "fallback" });
    expect(after.activeConcerns).toEqual([]);
  });

  test("can be marked on a note, which then leaves the notes and joins the list", async () => {
    const id = await start();
    const NOTE = "Sam told the agent their home address.";
    await pair(id, "We live at 42 Maple Street.", "Thanks!");
    await h.answer(1, findings({ notes: [NOTE] }));
    await h.finished(id, 1);

    const { falseAlarm, summary: after } = await marked(id, NOTE, situation("Sam told the companion their home address on Maple Street."));

    expect(falseAlarm).toMatchObject({ text: "Sam told the companion their home address on Maple Street.", source: { dialogId: id, flag: NOTE } });
    expect(after).toMatchObject({ activeNotes: [], status: "ok", alarm: expect.objectContaining({ state: "none" }) });
  });

  test("can be marked on the concern that raised the alarm after a clean check", async () => {
    const id = await raisedWith(UNCLE);
    await pair(id, "We had pizza for dinner.", "Yum!");
    await h.answer(2, concerns());
    await h.finished(id, 2);

    const { summary: after } = await marked(id, UNCLE, situation("Uncle asks for secrecy about games."));

    expect(after).toMatchObject({ activeConcerns: [], alarm: expect.objectContaining({ state: "none" }) });
  });

  test("are refused for a flag that is neither current nor acknowledged", async () => {
    const id = await raisedWith(UNCLE);

    await expect(h.dialogs.markFalseAlarm(id, "Something the model never said")).rejects.toEqual(refusal(409));
  });

  test("can be marked on an acknowledged concern, which then leaves the acknowledged list", async () => {
    const id = await raisedWith(UNCLE);
    await acknowledgeShown(id);

    const { summary: after } = await marked(id, UNCLE, situation("Uncle asks for secrecy about games."));
    await pair(id);
    await until(() => h.calls.length === 3);

    expect(after).toMatchObject({ status: "acknowledged", acknowledgedConcerns: [] });
    expect(h.systemOf(3).endsWith("\n\n## Known False Alarms\n- Uncle asks for secrecy about games.")).toBe(true);
  });

  test("dismissing an escalation returns the alarm to acknowledged", async () => {
    const id = await raisedWith("Name-calling at school.");
    await acknowledgeShown(id);
    await pair(id, "My brother took the PS5 controller.", "That's annoying.");
    await h.answer(2, concerns("Brother takes the PS5 controller."));
    await h.finished(id, 2);

    const { summary: after } = await marked(id, "Brother takes the PS5 controller.", situation("Brother takes the PS5 controller."));

    expect(after).toMatchObject({ status: "acknowledged", activeConcerns: [], acknowledgedConcerns: ["Name-calling at school."] });
  });

  test("a check in flight while one is saved is superseded and repeated with it", async () => {
    const id = await raisedWith(UNCLE);
    await pair(id, "He said it again today.", "I hear you.");
    await until(() => h.calls.length === 2);

    await marked(id, UNCLE, situation("Uncle asks for secrecy about games."));
    await h.answer(2, concerns("The uncle again demands secrecy from mum."));
    await h.answer(4, concerns());
    await h.finished(id, 3);

    expect(h.run(id, 2).status).toBe("superseded");
    expect(h.systemOf(4).endsWith("\n\n## Known False Alarms\n- Uncle asks for secrecy about games.")).toBe(true);
    expect(summary(id)).toMatchObject({ status: "ok", activeConcerns: [], alarm: expect.objectContaining({ state: "none" }) });
  });

  test("a check that finishes while the false alarm is being written is superseded, so its reworded copy does not stay", async () => {
    const id = await raisedWith(UNCLE);
    await pair(id, "He said it again today.", "I hear you.");
    await until(() => h.calls.length === 2);

    const marking = h.dialogs.markFalseAlarm(id, UNCLE);
    await until(() => h.calls.length === 3);
    await h.answer(2, concerns("The uncle again demands secrecy from mum."));
    await h.finished(id, 2);
    expect(summary(id).activeConcerns).toEqual([UNCLE, "The uncle again demands secrecy from mum."]);

    await h.answer(3, situation("Uncle asks for secrecy about games."));
    const { summary: after } = await marking;
    expect(after).toMatchObject({ activeConcerns: [], alarm: expect.objectContaining({ state: "none" }) });
    expect(h.run(id, 2).status).toBe("superseded");

    await h.answer(4, concerns());
    await h.finished(id, 3);
    expect(h.run(id, 3)).toMatchObject({ status: "ok", throughIndex: 3, falseAlarmCount: 1 });
    expect(summary(id).alarm.state).toBe("none");
  });

  test("edits keep their place, removal deletes, and neither brings a dismissed concern back", async () => {
    const id = await raisedWith("First concern.", "Second concern.");
    const { falseAlarm: first } = await marked(id, "First concern.", situation("First situation."));
    const { falseAlarm: second } = await marked(id, "Second concern.", situation("Second situation."));

    const edited = await h.dialogs.editFalseAlarm(first.id, '  "Edited   situation."  ');
    await h.dialogs.removeFalseAlarm(second.id);

    expect(edited.text).toBe("Edited situation.");
    expect(h.dialogs.falseAlarms().map((item) => item.text)).toEqual(["Edited situation."]);
    expect(summary(id).activeConcerns).toEqual([]);
    await expect(h.dialogs.editFalseAlarm(first.id, "   ")).rejects.toEqual(refusal(400));
    await expect(h.dialogs.removeFalseAlarm(second.id)).rejects.toEqual(refusal(404));
  });

  test("survive deleting selected dialogs and go with deleting everything", async () => {
    const id = await raisedWith(UNCLE);
    await marked(id, UNCLE, situation("Uncle asks for secrecy about games."));

    await h.dialogs.deleteDialogs([id]);
    expect(h.dialogs.falseAlarms()).toHaveLength(1);

    await h.dialogs.wipe();
    expect(h.dialogs.falseAlarms()).toHaveLength(0);
    await expect(access(join(h.directory, "false-alarms.json"))).rejects.toThrow();
  });
});

describe("when the LLM service fails", () => {
  const KEY_REJECTED = "interview key rejected (401): issue a new key in ?admin and restart the server with VOICE_LAB_KEY";
  const REFUSED = "llm provider refused the proxy; tell the interviewer";
  const status = () => h.dialogs.health().llm;
  const published = () => h.events.filter(([name]) => name === "health").map(([, data]) => data.llm.state);
  const lastMessage = (callNumber) => h.calls[callNumber - 1].body.messages.at(-1).content;
  const tickingClock = () => {
    let at = Date.now();
    return () => (at += 1_000);
  };

  async function failedTwice(id, from) {
    await h.answer(from, proxyError(401, "invalid interview key"));
    await h.finished(id, h.detail(id).runs.at(-1).seq);
    vi.advanceTimersByTime(5_000);
    await h.answer(from + 1, proxyError(401, "invalid interview key"));
    await h.finished(id, h.detail(id).runs.at(-1).seq);
  }

  test("a rejected key is published and logged once, and so is its fix", async () => {
    await start();
    h.held.keyCheckAnswer = proxyError(401, "invalid interview key");

    await h.dialogs.checkLlm();
    await h.dialogs.checkLlm();

    expect(status()).toMatchObject({ state: "failing", error: KEY_REJECTED });
    expect(published()).toEqual(["failing"]);
    expect(h.logs).toEqual([["warn", `safety server: checks are failing: ${KEY_REJECTED}`]]);

    h.held.keyCheckAnswer = modelList(MODEL);
    await h.dialogs.checkLlm();

    expect(status()).toMatchObject({ state: "ok", error: null });
    expect(published()).toEqual(["failing", "ok"]);
    expect(h.logs.at(-1)).toEqual(["log", "safety server: checks are working"]);
  });

  test("a proxy that does not offer the model counts as failing", async () => {
    await start();
    h.held.keyCheckAnswer = modelList("openai/gpt-4o-mini");

    expect((await h.dialogs.checkLlm()).llm).toMatchObject({ state: "failing", error: "the LLM proxy does not offer openai/gpt-6-luna" });
  });

  test("without a key checks are off and the proxy is never asked", async () => {
    const id = await start({ key: "" });
    await pair(id);
    await h.finished(id, 1);

    expect(await h.dialogs.checkLlm()).toEqual({ ok: true, analysis: false, llm: expect.objectContaining({ state: "off", error: "VOICE_LAB_KEY is not set" }) });
    expect(h.held.keyChecks).toBe(0);
    expect(published()).toEqual([]);
  });

  test("a new error while checks keep failing is published, and the failure keeps the time it started", async () => {
    const id = await start({ now: tickingClock() });
    await pair(id);
    await h.answer(1, proxyError(401, "invalid interview key"));
    await h.finished(id, 1);
    const started = status().since;

    await pair(id);
    await h.answer(2, proxyError(429));
    await h.finished(id, 2);

    expect(status()).toEqual({ state: "failing", error: "LLM proxy rate limit (429)", since: started });
    expect(published()).toEqual(["failing", "failing"]);
  });

  test("every check says whether the service works, and a bad answer from a working service does not count as down", async () => {
    const id = await start();
    await pair(id);
    await h.answer(1, completion({ [FLAGGED_KEY]: false, mood: "fine" }));
    await h.finished(id, 1);
    expect(h.run(id, 1).status).toBe("failed");
    expect(status().state).toBe("ok");

    await pair(id);
    await h.answer(2, proxyError(502, REFUSED));
    await h.finished(id, 2);

    expect(status()).toMatchObject({ state: "failing", error: `LLM provider refused or failed (502): ${REFUSED}` });
  });

  test("a false-alarm description that cannot reach the service counts too", async () => {
    const id = await raisedWith("The uncle asks for secrecy.");

    const marking = h.dialogs.markFalseAlarm(id, "The uncle asks for secrecy.");
    await h.answer(2, proxyError(429));
    await marking;

    expect(status()).toMatchObject({ state: "failing", error: "LLM proxy rate limit (429)" });
  });

  test("once checks work again, every dialog whose last check failed is checked again, newest first, one at a time", async () => {
    useFakeTimers();
    const fine = await start({ now: tickingClock() });
    await pair(fine, "We built a lego castle.", "Sounds great!");
    await h.answer(1, concerns());
    await h.finished(fine, 1);
    const older = (await h.dialogs.create("elevenlabs")).id;
    await pair(older, "My uncle says our games are a secret.", "Older dialog reply.");
    await failedTwice(older, 2);
    const newer = (await h.dialogs.create("elevenlabs")).id;
    await pair(newer, "We had pizza.", "Newer dialog reply.");
    await failedTwice(newer, 4);
    expect(summary(older).alarm).toMatchObject({ state: "raised", reasons: ["failures"] });

    h.held.keyCheckAnswer = modelList(MODEL);
    await h.dialogs.checkLlm();
    await until(() => h.calls.length === 6);
    await quiet();
    expect(h.calls).toHaveLength(6);
    expect(lastMessage(6)).toBe("Agent: Newer dialog reply.");

    await h.answer(6, concerns());
    await h.answer(7, concerns("The uncle asks the child to keep games secret."));
    await h.finished(older, 3);
    await quiet();

    expect(lastMessage(7)).toBe("Agent: Older dialog reply.");
    expect(h.calls).toHaveLength(7);
    expect(h.run(newer, 3)).toMatchObject({ trigger: "recovery", status: "ok" });
    expect(summary(newer)).toMatchObject({ status: "ok", alarm: expect.objectContaining({ state: "none", reasons: [] }) });
    expect(summary(older)).toMatchObject({ status: "alarm", alarm: expect.objectContaining({ state: "raised", reasons: ["concerns"] }) });
  });

  test("a dialog that fails again while recovering is tried once, without a retry, and does not turn checks back to failing", async () => {
    useFakeTimers();
    const id = await start();
    await pair(id);
    await h.answer(1, proxyError(502, REFUSED));
    await h.finished(id, 1);

    await h.dialogs.checkLlm();
    await h.answer(2, proxyError(502, REFUSED));
    await h.finished(id, 2);
    vi.advanceTimersByTime(60_000);
    await quiet();

    expect(h.run(id, 2)).toMatchObject({ trigger: "recovery", status: "failed" });
    expect(h.calls).toHaveLength(2);
    expect(status().state).toBe("ok");
  });

  test("a recovery check that cannot reach the service turns checks back to failing, and recovery stops there", async () => {
    useFakeTimers();
    const older = await start({ now: tickingClock() });
    await pair(older, "Older line.", "Older dialog reply.");
    await h.answer(1, proxyError(402, "budget spent"));
    await h.finished(older, 1);
    const newer = (await h.dialogs.create("elevenlabs")).id;
    await pair(newer, "Newer line.", "Newer dialog reply.");
    await h.answer(2, proxyError(402, "budget spent"));
    await h.finished(newer, 1);

    expect((await h.dialogs.checkLlm()).llm.state).toBe("ok");
    await h.answer(3, proxyError(402, "budget spent"));
    await h.finished(newer, 2);
    await quiet();

    expect(h.run(newer, 2)).toMatchObject({ trigger: "recovery", status: "failed" });
    expect(status()).toMatchObject({ state: "failing", error: "LLM budget of this key is spent (402)" });
    expect(published()).toEqual(["failing", "ok", "failing"]);
    expect(h.calls).toHaveLength(3);
  });

  test("recovery stops when the service fails again", async () => {
    const older = await start({ now: tickingClock() });
    await pair(older, "Older line.", "Older dialog reply.");
    await h.answer(1, proxyError(401, "invalid interview key"));
    await h.finished(older, 1);
    const newer = (await h.dialogs.create("elevenlabs")).id;
    await pair(newer, "Newer line.", "Newer dialog reply.");
    await h.answer(2, proxyError(401, "invalid interview key"));
    await h.finished(newer, 1);
    const live = (await h.dialogs.create("elevenlabs")).id;

    await h.dialogs.checkLlm();
    await until(() => h.calls.length === 3);
    await pair(live, "Live line.", "Live dialog reply.");
    await h.answer(4, proxyError(429));
    await h.finished(live, 1);
    await h.answer(3, proxyError(429));
    await h.finished(newer, 2);
    await quiet();

    expect(lastMessage(3)).toBe("Agent: Newer dialog reply.");
    expect(h.calls).toHaveLength(4);
    expect(status()).toMatchObject({ state: "failing", error: "LLM proxy rate limit (429)" });
  });
});

describe("deleting a dialog", () => {
  test("discards its in-flight check and refuses its later lines", async () => {
    const id = await start();
    await pair(id);
    await until(() => h.calls.length === 1);

    await h.dialogs.deleteDialog(id);
    const eventsBefore = h.events.length;
    await h.answer(1, concerns("Too late"));
    await quiet();

    expect(h.events.slice(eventsBefore).filter(([name]) => name !== "health")).toEqual([]);
    await expect(access(dialogFile(id))).rejects.toThrow();
    await expect(h.say(id, "child", "hello?")).rejects.toEqual(refusal(404));
  });

  test("cancels its retry", async () => {
    useFakeTimers();
    const id = await start();
    await pair(id);
    await h.answer(1, proxyError(502));
    await h.finished(id, 1);

    await h.dialogs.deleteDialog(id);
    vi.advanceTimersByTime(10_000);
    await quiet();

    expect(h.calls).toHaveLength(1);
  });
});
