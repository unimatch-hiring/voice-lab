import { useEffect, useRef, useState } from "react";
import type { EventBus } from "../lib/events";
import { observeCharacter, type CharacterMotion, type CharacterState } from "./characterModel";
import { Mouth, type MouthSource } from "./Mouth";

interface CharacterProps {
  bus: EventBus;
  source: MouthSource;
  session: "ready" | "connecting" | "active" | "error" | "ended";
}

export function Character({ bus, source, session }: CharacterProps) {
  const motion = useRef<CharacterMotion>({});
  const [state, setState] = useState<CharacterState>("listening");
  // The greeting can start before the session's start promise resolves.
  const connectedOrStarting = session === "active" || session === "connecting";

  useEffect(() => {
    setState("listening");
    if (connectedOrStarting) return observeCharacter(bus, setState, motion.current);
  }, [bus, connectedOrStarting]);

  return <Mouth source={source} motion={motion.current} pose={session === "active" ? state : session} />;
}
