import { useEffect, useMemo, useState } from "react";
import type { Status } from "../character/mood";
import { EventBus } from "../lib/events";
import { StageView } from "../stage/StageView";
import { useIdle } from "../stage/screen";
import { BenchTalk, createPlayer } from "./benchTalk";

/** `?stage&bench`: the whole-window stage on recordings, to look at it without a key. */
export function BenchStage() {
  const { bus, talk, player } = useMemo(() => {
    const bus = new EventBus();
    const player = createPlayer(import.meta.env.BASE_URL);
    return { bus, player, talk: new BenchTalk(bus, player) };
  }, []);
  const [status, setStatus] = useState<Status>("off");
  const hidden = useIdle(true);

  useEffect(() => () => player.close(), [player]);

  /** The commands settle the status at once, whatever they go on playing. */
  const run = (act: () => unknown) => () => {
    void act();
    setStatus(talk.status);
  };
  const buttons: [string, () => unknown][] = [
    ["Reply", () => talk.reply()],
    ["Visitor talks", () => talk.visitor()],
    ["Thinking", () => talk.think()],
    ["At rest", () => talk.rest()],
    ["Error", () => talk.fail()],
  ];

  return (
    <StageView character={{ source: talk.mouth, bus, status }} hidden={hidden}>
      <div className="stage-try-row">
        {buttons.map(([label, act]) => (
          <button key={label} type="button" className="stage-try" onClick={run(act)}>
            {label}
          </button>
        ))}
      </div>
    </StageView>
  );
}
