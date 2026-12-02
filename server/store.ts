import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";
import type { Conversation, Kid, KidSession, Parent, ParentSession } from "./contract.ts";

export interface Data {
  parents: Parent[];
  kids: Kid[];
  parentSessions: ParentSession[];
  kidSessions: KidSession[];
  conversations: Conversation[];
}

/** read() hands out a private copy, so a request that fails half-way changes nothing unless it calls write(). */
export interface Store {
  read(): Data;
  write(data: Data): void;
}

export function emptyData(): Data {
  return { parents: [], kids: [], parentSessions: [], kidSessions: [], conversations: [] };
}

export function createMemoryStore(initial: Data = emptyData()): Store {
  let data = structuredClone(initial);
  return {
    read: () => structuredClone(data),
    write: (next) => {
      data = structuredClone(next);
    },
  };
}

export function createFileStore(path: string): Store {
  return {
    read() {
      if (!existsSync(path)) return emptyData();
      return { ...emptyData(), ...(JSON.parse(readFileSync(path, "utf8")) as Partial<Data>) };
    },
    write(data) {
      const dir = dirname(path);
      mkdirSync(dir, { recursive: true });
      // Same folder as the target so the rename stays on one filesystem: a crash leaves the old file or the new one, never half of either.
      const temp = join(dir, `.${basename(path)}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
      writeFileSync(temp, JSON.stringify(data));
      renameSync(temp, path);
    },
  };
}
