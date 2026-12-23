import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Status } from "../character/mood";
import { loadConfig } from "./config";
import { EventBus } from "./events";
import { createSession } from "./pipeline/createSession";
import type { Engine, SessionDeps, VoiceSession } from "./pipeline/session";
import { useSafety } from "./safety/useSafety";
import { Recorder, fixtureFilename, toFixtureJson } from "./recorder";
import { loadToken } from "./tokenStore";
import { createTransport, WorkerError } from "./transport";
import type { TurnMetrics } from "./types";

/**
 * Turns a failed start into something the visitor can act on. The browser's own wording
 * for a denied microphone ("Permission denied") does not say which permission, or where.
 */
export function startFailureMessage(e: unknown, engine: Engine = "elevenlabs"): string {
  const name = e instanceof DOMException ? e.name : "";
  const raw = e instanceof Error ? e.message : String(e);

  if (name === "NotAllowedError" || /permission|denied/i.test(raw)) {
    return "The microphone is blocked. Allow it in the address bar, then start again.";
  }
  if (name === "NotFoundError") {
    return "No microphone found. Connect one and start again.";
  }
  // The Worker answers a spent voice budget with 402 for a ticket and a close reason on the socket.
  if ((e instanceof WorkerError && e.status === 402) || /voice budget/i.test(raw)) {
    return "This key has used its voice budget. Ask the interviewer for a new key.";
  }
  // Past the microphone, the backup engine fails on our key or on a service it depends on:
  // a Worker 502 or a dropped socket is not the visitor's token.
  if (engine === "deepgram") {
    if (e instanceof WorkerError && e.status === 401) {
      return "The access token was not accepted or has expired. Open settings and paste it again.";
    }
    return "Backup engine is unavailable right now, try again later.";
  }
  if (/401|403|token/i.test(raw)) {
    return "The access token was rejected. Open settings and paste it again.";
  }
  return raw;
}

/**
 * One voice conversation at a time: the key, the engine it is on, starting, ending and what
 * went wrong. Pages only draw it, so every page talks the same way.
 */
export function useConversation() {
  // The token comes from IndexedDB, i.e. asynchronously, so config lives in state.
  // The first render is offline and flips to live mode once the token is read.
  const [storedToken, setStoredToken] = useState("");
  const [tokenReady, setTokenReady] = useState(false);
  const config = useMemo(() => loadConfig(storedToken), [storedToken]);

  useEffect(() => {
    let alive = true;
    loadToken().then((t) => {
      if (!alive) return;
      setStoredToken(t);
      setTokenReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);
  const bus = useMemo(() => new EventBus(), []);
  const { monitoring, watch } = useSafety(bus);
  const [error, setError] = useState<string | null>(null);
  // The waterfall scrolls a 6s window, so a finished turn vanishes from it within
  // seconds. Keeping the metrics means the result of the run stays on screen —
  // which, for a product about honest timings, is the whole point.
  const [metrics, setMetrics] = useState<TurnMetrics | null>(null);
  const [talking, setTalking] = useState(false);
  /** A start is in flight: each one opens a paid session, so a second press must not. */
  const [starting, setStarting] = useState(false);
  /** Starting or ending; either way a press now must wait. */
  const busyRef = useRef(false);
  /** The microphone is closed and the last words are on their way. */
  const [ending, setEnding] = useState(false);
  /** Bumped on teardown, so a start that resolves afterwards knows its session was abandoned. */
  const generationRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  /** Who ended the last conversation, so the transport row can say so. */
  const [endedBy, setEndedBy] = useState<"user" | "agent" | "error" | null>(null);
  // Detection knobs, adjustable between sessions from the settings panel.

  // Fixture recording, ours and off by default: `?record` adds a control that saves the
  // conversation to a JSON file.
  const recording = useMemo(() => new URLSearchParams(location.search).has("record"), []);
  const recorder = useMemo(() => new Recorder(bus), [bus]);
  const [savedAs, setSavedAs] = useState<string | null>(null);
  // The session is built before the save helper exists, and its `onEnded` needs to call it.
  const saveRecordingRef = useRef<(() => void) | null>(null);

  const transport = useMemo(
    () => createTransport({ workerUrl: config.workerUrl, vibeToken: config.vibeToken }),
    [config],
  );

  // The engine is set per key in the admin page and can be switched mid-session, so it
  // is asked for on load (for the notice) and again before every conversation.
  const [engine, setEngine] = useState<Engine>("elevenlabs");
  useEffect(() => {
    if (config.offline) return;
    let alive = true;
    transport
      .engine()
      .then((e) => alive && setEngine(e))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [config, transport]);

  const sessionRef = useRef<VoiceSession | null>(null);
  /** The engine the last start attempt used, so its failure is worded for that engine. */
  const engineRef = useRef<Engine>("elevenlabs");

  const sessionDeps = useMemo((): SessionDeps => {
    return {
      bus,
      transport,
      onTurn: (turn) => {
        setMetrics(turn);
        recorder.addTurn(turn);
      },
      onEnded: (reason, message) => {
        watch.end();
        setTalking(false);
        // The agent can hang up on its own, in which case the transport button is never
        // pressed — without this the recording of that conversation is simply lost.
        if (reason !== "user") saveRecordingRef.current?.();
        // The agent hanging up is a normal ending, not a failure worth an error style.
        setError(
          reason === "error"
            ? (message ?? "The conversation dropped. Start it again to keep talking.")
            : null,
        );
        setEndedBy(reason);
      },
    };
  }, [bus, transport, recorder, watch]);

  // Stable across renders on purpose. The mouth's animation loop depends on this
  // callback, and handing it a fresh arrow every render used to tear the loop down
  // mid-reply and leave the character frozen with its mouth open.
  const mouthSource = useCallback(() => sessionRef.current?.mouthSpectrum() ?? null, []);

  /** Downloads the finished conversation as a fixture file. */
  const saveRecording = () => {
    const conversation = recorder.stop();
    if (!conversation) return;

    const name = fixtureFilename(conversation);
    const url = URL.createObjectURL(
      new Blob([toFixtureJson(conversation)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    setSavedAs(name);
  };
  saveRecordingRef.current = recording ? saveRecording : null;

  const toggleConversation = async () => {
    if (busyRef.current) return;
    setError(null);
    const running = sessionRef.current;
    if (running?.isRunning) {
      busyRef.current = true;
      setEnding(true);
      try {
        await watch.lastWords(running);
        // It ended by itself meanwhile: `onEnded` has saved the recording and said why.
        if (!running.isRunning) return;
        await running.stop();
      } finally {
        busyRef.current = false;
        setEnding(false);
      }
      watch.end();
      setTalking(false);
      setEndedBy("user");
      if (recording) saveRecording();
      return;
    }
    busyRef.current = true;
    setStarting(true);
    try {
      setEndedBy(null);
      if (recording) {
        setSavedAs(null);
        recorder.start();
      }
      // An old Worker without the engine route means the default engine, not a failure.
      const current = await transport.engine().catch(() => "elevenlabs" as const);
      if (!mountedRef.current) return;
      setEngine(current);
      engineRef.current = current;
      const generation = generationRef.current;
      watch.begin();
      const session = createSession(current, sessionDeps);
      sessionRef.current = session;
      await session.start();
      // Torn down mid-start: stop() then found nothing open yet, so the session is ours to close.
      if (generation !== generationRef.current) {
        await session.stop();
        return;
      }
      setTalking(true);
    } catch (e) {
      setError(startFailureMessage(e, engineRef.current));
      setTalking(false);
    } finally {
      busyRef.current = false;
      setStarting(false);
    }
  };

  useEffect(
    () => () => {
      generationRef.current += 1;
      void sessionRef.current?.stop();
      sessionRef.current = null;
    },
    [sessionDeps],
  );

  const status: Status = error ? "failed" : talking ? "live" : "off";
  return {
    /** Everything the character on the page needs to live this conversation. */
    character: { source: mouthSource, bus, status },
    storedToken,
    setStoredToken,
    tokenReady,
    config,
    bus,
    error,
    metrics,
    talking,
    starting,
    ending,
    /** Whether the parent's alerts work for this conversation. */
    monitoring,
    endedBy,
    recording,
    savedAs,
    engine,
    toggleConversation,
  };
}
