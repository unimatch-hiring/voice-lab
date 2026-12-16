import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomBytes } from "node:crypto";

export const DIALOG_ID = /^[0-9a-f-]{36}$/;
const DIALOG_FILE = /^([0-9a-f-]{36})\.json$/;
const DIALOG_COPY = /^([0-9a-f-]{36})\.json(?:\.tmp-[0-9a-f]{12})?$/;

const isDialog = (value, id) =>
  value?.version === 1 && value.id === id && Array.isArray(value.lines) && Array.isArray(value.runs) &&
  Array.isArray(value.dismissed) && typeof value.alarm === "object" && value.alarm !== null;

async function writeAtomically(file, data) {
  const temporary = `${file}.tmp-${randomBytes(6).toString("hex")}`;
  try {
    await writeFile(temporary, data, { mode: 0o600 });
    await rename(temporary, file);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

async function loadDialogs(directory) {
  const dialogs = new Map();
  for (const name of (await readdir(directory)).sort()) {
    const id = DIALOG_FILE.exec(name)?.[1];
    if (!id) continue;
    try {
      const dialog = JSON.parse(await readFile(join(directory, name), "utf8"));
      if (!isDialog(dialog, id)) throw new Error("not a version 1 dialog");
      dialogs.set(id, { ...dialog, acknowledged: dialog.acknowledged ?? [] });
    } catch (error) {
      console.warn(`safety store: skipped ${name}: ${error.message}`);
    }
  }
  return dialogs;
}

async function loadFalseAlarms(file) {
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  try {
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed?.falseAlarms)) throw new Error("no falseAlarms list");
    return parsed.falseAlarms;
  } catch (error) {
    console.warn(`safety store: ignored false-alarms.json: ${error.message}`);
    return [];
  }
}

export async function openStore(dataDir) {
  const dialogsDir = join(dataDir, "dialogs");
  const falseAlarmsFile = join(dataDir, "false-alarms.json");
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await mkdir(dialogsDir, { recursive: true, mode: 0o700 });

  const dialogs = await loadDialogs(dialogsDir);
  let falseAlarms = await loadFalseAlarms(falseAlarmsFile);
  const chains = new Map();

  const serialize = (file, task) => {
    const next = (chains.get(file) ?? Promise.resolve()).then(task);
    const settled = next.catch(() => {});
    chains.set(file, settled);
    settled.then(() => chains.get(file) === settled && chains.delete(file));
    return next;
  };

  const dialogFile = (id) => join(dialogsDir, `${id}.json`);
  const copiesOnDisk = async (belongs) =>
    (await readdir(dialogsDir)).filter((name) => {
      const id = DIALOG_COPY.exec(name)?.[1];
      return id !== undefined && belongs(id);
    });
  const removeCopies = (names) => Promise.all(names.map((name) => rm(join(dialogsDir, name), { force: true })));
  const holds = (dialog) => dialogs.get(dialog.id) === dialog;
  const flush = () => Promise.all([...chains.values()]);

  return {
    dialogsDir,
    falseAlarmsFile,
    dialog: (id) => dialogs.get(id) ?? null,
    allDialogs: () => [...dialogs.values()],
    holds,
    flush,

    addDialog(dialog) {
      dialogs.set(dialog.id, dialog);
      return this.saveDialog(dialog);
    },

    saveDialog(dialog) {
      if (!holds(dialog)) return Promise.resolve(false);
      return serialize(dialogFile(dialog.id), async () => {
        if (!holds(dialog)) return false;
        await writeAtomically(dialogFile(dialog.id), JSON.stringify(dialog, null, 2));
        return true;
      });
    },

    deleteDialog(id) {
      dialogs.delete(id);
      return serialize(dialogFile(id), async () => removeCopies(await copiesOnDisk((owner) => owner === id)));
    },

    falseAlarms: () => falseAlarms,

    replaceFalseAlarms(next) {
      falseAlarms = next;
      return serialize(falseAlarmsFile, () =>
        writeAtomically(falseAlarmsFile, JSON.stringify({ version: 1, falseAlarms }, null, 2)));
    },

    async wipe() {
      const ids = [...dialogs.keys()];
      dialogs.clear();
      falseAlarms = [];
      await flush();
      await removeCopies(await copiesOnDisk((owner) => !dialogs.has(owner)));
      await serialize(falseAlarmsFile, () => rm(falseAlarmsFile, { force: true }));
      return ids;
    },
  };
}
