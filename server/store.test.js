// @vitest-environment node
import { randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { newDialog } from "./analysis.js";
import { openStore } from "./store.js";
import { concerns, dialogsHarness, removeDirectory, temporaryDirectory, until } from "./testing.js";

let directory;
const harnesses = [];

beforeEach(async () => {
  directory = await temporaryDirectory();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const harness of harnesses.splice(0)) await harness.close();
  await removeDirectory(directory);
});

async function open() {
  const harness = await dialogsHarness({ dataDir: directory });
  harnesses.push(harness);
  return harness;
}

async function writeDialog(changes) {
  const dialog = { ...newDialog(randomUUID(), "elevenlabs", Date.now()), ...changes };
  await writeFile(join(directory, "dialogs", `${dialog.id}.json`), JSON.stringify(dialog));
  return dialog;
}

const mode = async (path) => (await stat(path)).mode & 0o777;

test("a dialog and its lines survive a new server instance on the same directory", async () => {
  const first = await open();
  const { id } = await first.dialogs.create("deepgram");
  await first.say(id, "child", "Hello there");
  await first.dialogs.end(id, "user");
  await first.close();
  harnesses.length = 0;

  const second = await open();

  expect(second.detail(id)).toMatchObject({ engine: "deepgram", endedBy: "user", lines: [expect.objectContaining({ index: 0, speaker: "child", text: "Hello there" })] });
});

test("directories are 0700 and files 0600, with no temporary file left behind", async () => {
  const dataDir = join(directory, "fresh");
  const harness = await dialogsHarness({ dataDir });
  harnesses.push(harness);
  const { id } = await harness.dialogs.create("elevenlabs");
  await harness.say(id, "child", "Hi");
  await harness.store.replaceFalseAlarms([{ id: "0123456789abcdef", text: "x", createdAt: 1, updatedAt: 1, derivedBy: "llm", source: { dialogId: id, flag: "x" } }]);

  expect(await mode(dataDir)).toBe(0o700);
  expect(await mode(join(dataDir, "dialogs"))).toBe(0o700);
  expect(await mode(join(dataDir, "dialogs", `${id}.json`))).toBe(0o600);
  expect(await mode(join(dataDir, "false-alarms.json"))).toBe(0o600);
  expect(await readdir(join(dataDir, "dialogs"))).toEqual([`${id}.json`]);
});

test("deleting a dialog also removes a temporary copy of it that a crash left behind", async () => {
  const harness = await open();
  const { id } = await harness.dialogs.create("elevenlabs");
  const { id: other } = await harness.dialogs.create("elevenlabs");
  await harness.say(id, "child", "Our house is at 42 Maple Street");
  await harness.store.flush();
  await writeFile(join(directory, "dialogs", `${id}.json.tmp-0123456789ab`), "{\"lines\":[");

  await harness.dialogs.deleteDialog(id);

  expect(await readdir(join(directory, "dialogs"))).toEqual([`${other}.json`]);
});

test("deleting everything removes the server's own files and nothing else in the folder", async () => {
  const harness = await open();
  const { id } = await harness.dialogs.create("elevenlabs");
  await harness.store.flush();
  const dialogsDir = join(directory, "dialogs");
  await writeFile(join(dialogsDir, `${id}.json.tmp-0123456789ab`), "{\"lines\":[");
  await writeFile(join(dialogsDir, "notes.md"), "mine");
  await mkdir(join(dialogsDir, "my-other-project"));
  await writeFile(join(dialogsDir, "my-other-project", "important.txt"), "mine too");

  await harness.dialogs.wipe();

  expect((await readdir(dialogsDir)).sort()).toEqual(["my-other-project", "notes.md"]);
  expect(await readFile(join(dialogsDir, "my-other-project", "important.txt"), "utf8")).toBe("mine too");
});

test("an unreadable dialog file is skipped with a warning, left alone, and the rest is served", async () => {
  await (await openStore(directory)).flush();
  const good = await writeDialog({});
  const broken = join(directory, "dialogs", `${randomUUID()}.json`);
  await writeFile(broken, "{ not json");
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

  const harness = await open();

  expect(harness.dialogs.list().map((summary) => summary.id)).toEqual([good.id]);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining(broken.split("/").at(-1)));
  expect(await readFile(broken, "utf8")).toBe("{ not json");
});

test("a check left running by a crash is failed on load without counting as a failure", async () => {
  await (await openStore(directory)).flush();
  const crashed = await writeDialog({
    endedAt: 5,
    endedBy: "user",
    consecutiveFailures: 1,
    runs: [{ seq: 1, trigger: "agent-turn", status: "running", startedAt: 1, finishedAt: null, fromIndex: 0, throughIndex: 0, falseAlarmCount: 0, requestBytes: 10 }],
  });

  const harness = await open();
  await harness.store.flush();
  const stored = JSON.parse(await readFile(join(directory, "dialogs", `${crashed.id}.json`), "utf8"));

  expect(stored.runs[0]).toMatchObject({ status: "failed", error: "interrupted by server restart" });
  expect(stored.consecutiveFailures).toBe(1);
  expect(stored.alarm.state).toBe("none");
});

test("a dialog stored before acknowledgements existed loads with none acknowledged", async () => {
  await (await openStore(directory)).flush();
  const { acknowledged: _, ...old } = newDialog(randomUUID(), "elevenlabs", Date.now());
  await writeFile(join(directory, "dialogs", `${old.id}.json`), JSON.stringify({ ...old, alarm: { ...old.alarm, acknowledgedCount: null } }));

  const harness = await open();

  expect(harness.detail(old.id)).toMatchObject({ acknowledgedConcerns: [], activeConcerns: [], status: "none" });
});

test("a check stored before notes existed keeps its flags as concerns and has no notes", async () => {
  await (await openStore(directory)).flush();
  const old = await writeDialog({
    endedAt: 5,
    endedBy: "user",
    runs: [{ seq: 1, trigger: "agent-turn", status: "ok", startedAt: 1, finishedAt: 2, fromIndex: 0, throughIndex: 1, falseAlarmCount: 0, requestBytes: 10, flagged: true, flags: ["Vasya says he lives in Oregon."] }],
    alarm: { state: "raised", reasons: ["concerns"], raisedAt: 2, acknowledgedAt: null },
  });

  const harness = await open();

  expect(harness.detail(old.id)).toMatchObject({ status: "alarm", activeConcerns: ["Vasya says he lives in Oregon."], activeNotes: [] });
});

test("a live dialog gets its inactivity timer back with the time that was left", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await (await openStore(directory)).flush();
  const live = await writeDialog({ lastActivityAt: Date.now() - 599_000 });
  const overdue = await writeDialog({ lastActivityAt: Date.now() - 700_000 });

  const harness = await open();
  await until(() => harness.detail(overdue.id).endedBy === "timeout", "overdue dialog to end");
  expect(harness.detail(live.id).live).toBe(true);

  vi.advanceTimersByTime(1_000);
  await until(() => harness.detail(live.id).endedBy === "timeout", "live dialog to time out");
});

test("a check interrupted by a restart runs again once the key check passes", async () => {
  await (await openStore(directory)).flush();
  const crashed = await writeDialog({
    endedAt: 5,
    endedBy: "user",
    lines: [{ index: 0, speaker: "child", text: "My uncle hit me.", at: 1 }, { index: 1, speaker: "agent", text: "I'm sorry.", at: 2 }],
    runs: [{ seq: 1, trigger: "agent-turn", status: "running", startedAt: 3, finishedAt: null, fromIndex: 0, throughIndex: 1, falseAlarmCount: 0, requestBytes: 10 }],
  });
  const harness = await open();

  await harness.dialogs.checkLlm();
  await harness.answer(1, concerns("The uncle hit the child."));
  await harness.finished(crashed.id, 2);

  expect(harness.run(crashed.id, 2)).toMatchObject({ trigger: "recovery", status: "ok", throughIndex: 1 });
  expect(harness.detail(crashed.id)).toMatchObject({ status: "alarm", activeConcerns: ["The uncle hit the child."] });
});
