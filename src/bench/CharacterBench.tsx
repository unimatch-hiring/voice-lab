import { useEffect, useMemo, useRef, useState } from "react";
import { Character } from "../character/Character";
import type { Status } from "../character/mood";
import type { Stage } from "../character/stage";
import { EventBus } from "../lib/events";
import { Mouth } from "../scene/Mouth";
import { BenchTalk, createPlayer } from "./benchTalk";

/**
 * The 3D character next to the portrait it replaces, both driven by the same recordings.
 * Every state can be held for as long as it takes to look at it.
 */
export function CharacterBench() {
  const { bus, talk, player } = useMemo(() => {
    const bus = new EventBus();
    const player = createPlayer(import.meta.env.BASE_URL);
    return { bus, player, talk: new BenchTalk(bus, player) };
  }, []);
  const stage = useRef<Stage | null>(null);
  const [status, setStatus] = useState<Status>("off");
  const [readout, setReadout] = useState("loading");
  const reason = useRef("");

  useEffect(() => {
    const id = setInterval(() => {
      setStatus(talk.status);
      const running = stage.current;
      setReadout(
        running
          ? `${running.mood}${running.fps ? ` · ${Math.round(running.fps)} fps` : ""}`
          : reason.current || "loading",
      );
    }, 100);
    return () => {
      clearInterval(id);
      player.close();
    };
  }, [talk, player]);

  const states: [string, () => unknown][] = [
    ["At rest", () => talk.rest()],
    ["Listening", () => talk.listen()],
    ["Visitor talks", () => talk.visitor()],
    ["Thinking", () => talk.think()],
    ["Reply", () => talk.reply()],
    ["Error", () => talk.fail()],
  ];

  return (
    <section className="panel" aria-label="Character bench">
      <div className="panel-head">
        <span className="mode" data-live={status === "live"}>
          character
        </span>
        <span className="spacer" />
        <span data-testid="character-readout">{readout}</span>
      </div>
      <div className="panel-body">
        <div className="bench-pair">
          <div>
            <Character
              source={talk.mouth}
              bus={bus}
              status={status}
              onStage={(opened, why) => {
                stage.current = opened;
                reason.current = why ? `portrait: ${why}` : "";
              }}
            />
            <p className="hint">3D character</p>
          </div>
          <div>
            <Mouth source={talk.mouth} />
            <p className="hint">Portrait, as on the site today</p>
          </div>
        </div>
        <div className="transport">
          <button type="button" className="talk" onClick={() => void talk.whole()}>
            Play a whole conversation
          </button>
          {states.map(([label, run]) => (
            <button key={label} type="button" className="settings-toggle bench-state" onClick={() => void run()}>
              {label}
            </button>
          ))}
          <button
            type="button"
            className="settings-toggle bench-state"
            onClick={() => void talk.interrupt()}
          >
            Interrupt the reply
          </button>
        </div>
        <p className="hint">
          No microphone and no key: both voices are recordings. Start the reply, then interrupt
          it mid-word.
        </p>
      </div>
    </section>
  );
}
