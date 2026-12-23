import { useEffect, useMemo, useState } from "react";
import type { EventBus } from "../events";
import type { VoiceSession } from "../pipeline/session";
import { safetyUrl } from "./address";
import { Collector } from "./collector";
import { Outbox, type Monitoring } from "./outbox";

export const OFFLINE_NOTICE =
  "Parent alerts are offline. What is said now stays in this browser and is sent when the safety server is back.";

/** How long the end of a conversation waits for words already spoken but not yet recognised. */
const LAST_TEXT_MS = 1500;

/** Sends the conversation on `bus` to the safety server, where there is one. */
export function useSafety(bus: EventBus) {
  const url = useMemo(() => safetyUrl(), []);
  const [monitoring, setMonitoring] = useState<Monitoring>(url ? "connecting" : "off");
  const outbox = useMemo(() => new Outbox(url, setMonitoring), [url]);
  const collector = useMemo(() => new Collector((line) => outbox.add(line)), [outbox]);

  useEffect(() => {
    if (!url) return;
    const detach = collector.attach(bus);
    const leave = () => collector.end();
    window.addEventListener("pagehide", leave);
    outbox.start();
    return () => {
      leave();
      window.removeEventListener("pagehide", leave);
      detach();
      outbox.stop();
    };
  }, [url, bus, outbox, collector]);

  // Apart from `monitoring` and never rebuilt: the session hangs on these, and a change would end it.
  const watch = useMemo(
    () => ({
      begin: () => collector.begin(),
      end: () => collector.end(),
      /** Closes the microphone and gives the last words a moment to arrive. */
      async lastWords(session: VoiceSession) {
        if (!url) return;
        session.mute();
        await collector.lastText(LAST_TEXT_MS);
      },
    }),
    [collector, url],
  );
  return { monitoring, watch };
}
