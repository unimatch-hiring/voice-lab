import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ForgetTarget, KidConversationView } from "../../server/contract";
import { App } from "../App";
import { createCapture } from "./capture";
import { agentFromStoredKey, createElevenAnalyst } from "../lib/analyst/elevenAnalyst";
import { collectDevice } from "./fingerprint";
import { createKidApi, DeviceChangedError, KidApiError } from "./kidApi";
import "../scene/tokens.css";
import "./kids.css";
import { KID_STRINGS, pickLanguage } from "./strings";
import type { KidLanguage } from "../../server/contract";

const REFRESH_DEBOUNCE_MS = 600;
const sessionKey = (link: string) => `kids.session.${link}`;

type Phase = "loading" | "unknown-link" | "no-password" | "password" | "ready";

export function KidPage() {
  const linkToken = useMemo(() => new URLSearchParams(location.search).get("kid") ?? "", []);
  const [phase, setPhase] = useState<Phase>("loading");
  const [kidName, setKidName] = useState("");
  const [lang, setLang] = useState<KidLanguage>(() => pickLanguage());
  const t = KID_STRINGS[lang];
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  const [instructions, setInstructions] = useState("");
  const [view, setView] = useState<KidConversationView | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const tokenRef = useRef<string | null>(null);
  const api = useMemo(
    () => createKidApi({ device: collectDevice(), getSession: () => tokenRef.current }),
    [],
  );

  const askPassword = useCallback(
    (note: string | null) => {
      tokenRef.current = null;
      sessionStorage.removeItem(sessionKey(linkToken));
      setMessage(note);
      setPhase("password");
    },
    [linkToken],
  );

  /** Every kid call goes through here so a changed device always lands on the password form (R5). */
  const guarded = useCallback(
    async <T,>(run: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await run();
      } catch (e) {
        if (e instanceof DeviceChangedError) askPassword(t.deviceChanged);
        else if (e instanceof KidApiError && e.code === "unauthorized") {
          askPassword(t.passwordAgain);
        } else setMessage(t.genericError);
        return undefined;
      }
    },
    [askPassword, t],
  );

  const loadSignedIn = useCallback(async () => {
    const res = await guarded(() => api.instructions());
    if (!res) return;
    setInstructions(res.instructions);
    setPhase("ready");
    const conv = await guarded(() => api.conversation());
    if (conv) setView(conv.conversation);
  }, [api, guarded]);

  useEffect(() => {
    if (!linkToken) {
      setPhase("unknown-link");
      return;
    }
    let alive = true;
    (async () => {
      let info;
      try {
        info = await api.linkInfo(linkToken);
      } catch {
        if (alive) setPhase("unknown-link");
        return;
      }
      if (!alive) return;
      setKidName(info.kidName);
      setLang(pickLanguage(info.kidLanguage));
      if (!info.hasPassword) return setPhase("no-password");
      const stored = sessionStorage.getItem(sessionKey(linkToken));
      if (stored) {
        tokenRef.current = stored;
        await loadSignedIn();
      } else setPhase("password");
    })();
    return () => {
      alive = false;
    };
  }, [api, linkToken, loadSignedIn]);

  const signIn = async (ev: React.FormEvent) => {
    ev.preventDefault();
    setMessage(null);
    try {
      const res = await api.createSession(linkToken, password);
      tokenRef.current = res.sessionToken;
      sessionStorage.setItem(sessionKey(linkToken), res.sessionToken);
      setPassword("");
      await loadSignedIn();
    } catch (e) {
      setMessage(
        e instanceof KidApiError && e.code === "bad-password"
          ? t.wrongPassword
          : t.genericError,
      );
    }
  };

  const refresh = useCallback(async () => {
    const conv = await guarded(() => api.conversation());
    if (conv) setView(conv.conversation);
  }, [api, guarded]);

  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(refreshTimer.current), []);

  // The same agent, in ElevenLabs Chat Mode (text only, no microphone), labels each kid message (Option 1).
  // No voice fallback here: a second voice session next to the kid's call tore both down.
  const analyst = useMemo(() => createElevenAnalyst({ getAgent: agentFromStoredKey, voiceFallback: false }), []);
  useEffect(() => () => void analyst.close(), [analyst]);

  const capture = useMemo(
    () =>
      createCapture(api, {
        analyst,
        onError: (e) => {
          if (e instanceof DeviceChangedError) askPassword(t.deviceChanged);
        },
        onPosted: () => {
          clearTimeout(refreshTimer.current);
          refreshTimer.current = setTimeout(() => void refresh(), REFRESH_DEBOUNCE_MS);
        },
      }),
    [api, analyst, askPassword, refresh, t],
  );

  const forget = async (target: ForgetTarget) => {
    const conv = await guarded(() => api.forget(target));
    if (conv) setView(conv.conversation);
  };

  if (phase === "loading") return <main className="shell kids-shell">{t.loading}</main>;
  if (phase === "unknown-link") {
    return (
      <main className="shell kids-shell">
        <header className="masthead">
          <h1>{t.unknownLinkTitle}</h1>
          <p>{t.unknownLinkBody}</p>
        </header>
      </main>
    );
  }
  if (phase === "no-password") {
    return (
      <main className="shell kids-shell">
        <header className="masthead">
          <h1>{t.greeting(kidName)}</h1>
          <p>{t.noPasswordBody}</p>
        </header>
      </main>
    );
  }
  if (phase === "password") {
    return (
      <main className="shell kids-shell">
        <header className="masthead">
          <h1>{t.greeting(kidName)}</h1>
        </header>
        <section className="panel">
          <div className="panel-head">
            <label htmlFor="kid-password" className="readout">
              {t.passwordLabel}
            </label>
          </div>
          <form className="panel-body kids-signin" onSubmit={signIn}>
            <input
              id="kid-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
            />
            <button className="talk" type="submit" disabled={!password}>
              {t.passwordButton}
            </button>
            {message && (
              <p className="kids-error" role="alert">
                {message}
              </p>
            )}
          </form>
        </section>
      </main>
    );
  }

  const topics = (view?.topics ?? []).slice(0, 12);
  return (
    <div className="kids-page">
      <div className="kids-main">
        <App systemPrompt={instructions} onEvent={capture} />
      </div>
      <aside className="panel kids-talked">
        <div className="panel-head">
          <h2 className="readout">{t.talkedTitle}</h2>
        </div>
        <div className="panel-body kids-body">
          {message && (
            <p className="kids-error" role="alert">
              {message}
            </p>
          )}
          {topics.length === 0 ? (
            <p className="kids-empty">{t.talkedEmpty}</p>
          ) : (
            <ul>
              {topics.map((item) => (
                <li key={item.topic}>
                  <span className="kids-topic">{item.title}</span>
                  <button
                    type="button"
                    className="kids-forget"
                    aria-label={t.forgetLabel(item.title)}
                    onClick={() => forget({ type: "topic", topic: item.topic })}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="kids-hint">{t.forgetHint}</p>
        </div>
      </aside>
    </div>
  );
}
