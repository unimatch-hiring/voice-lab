import { expect, test } from "vitest";
import { MoodReader, type Mood } from "../character/mood";
import { EventBus } from "../lib/events";
import { BenchTalk, type Player } from "./benchTalk";

/** A player whose recordings end when the test says so. */
function fakePlayer() {
  let finish: (() => void) | null = null;
  const loud = new Uint8Array(1024).fill(200, 0, 120);
  const player: Player & { end(): void } = {
    play: () => new Promise((done) => (finish = done)),
    stop: () => player.end(),
    end: () => {
      finish?.();
      finish = null;
    },
    spectrum: () => (finish ? loud : null),
  };
  return player;
}

function setUp() {
  const bus = new EventBus();
  const player = fakePlayer();
  const talk = new BenchTalk(bus, player);
  const reader = new MoodReader(bus);
  const mood = (later = 0): Mood => reader.at(performance.now() + later, talk.status);
  return { player, talk, reader, mood };
}

test("each button puts the character in its state", async () => {
  const { talk, mood } = setUp();
  talk.rest();
  expect(mood()).toBe("resting");
  talk.listen();
  expect(mood()).toBe("listening");
  talk.think();
  expect(mood(500)).toBe("thinking");
  void talk.reply();
  expect(mood()).toBe("speaking");
  talk.fail();
  expect(mood()).toBe("troubled");
});

test("only the agent's voice moves the mouth", async () => {
  const { talk } = setUp();
  void talk.reply();
  expect(talk.mouth()).not.toBeNull();
  void talk.visitor();
  expect(talk.mouth()).toBeNull();
});

test("interrupting stops the reply and is read as a barge-in", async () => {
  const { talk, reader, mood } = setUp();
  const reply = talk.reply();
  void talk.interrupt();
  expect(await reply).toBe(false);
  expect(reader.interruptions).toBe(1);
  expect(mood()).toBe("hearing");
  expect(talk.mouth()).toBeNull();
});

test("there is nothing to interrupt while no reply plays", async () => {
  const { talk, reader } = setUp();
  talk.listen();
  expect(await talk.interrupt()).toBe(false);
  expect(reader.interruptions).toBe(0);
});

test("the whole conversation ends at rest and never shows a failure", async () => {
  const seen: string[] = [];
  const instant: Player = { play: async () => undefined, stop: () => undefined, spectrum: () => null };
  const talk: BenchTalk = new BenchTalk(new EventBus(), instant, async () => void seen.push(talk.status));
  // Nothing to talk over when a recording ends at once, so the barge-in is taken as done.
  talk.interrupt = async () => true;
  await talk.whole();
  expect(seen).toContain("live");
  expect(seen).not.toContain("failed");
  expect(talk.status).toBe("off");
});
