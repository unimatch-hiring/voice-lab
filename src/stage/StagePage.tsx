import { useEffect, useState } from "react";
import { BACKUP_ENGINE_NOTICE } from "../lib/engine";
import { saveToken } from "../lib/tokenStore";
import { useConversation } from "../lib/useConversation";
import { StageView } from "./StageView";
import { useIdle, useScreenOn } from "./screen";

const NOT_KEPT = "This browser does not let the page save the token. It works until you close or reload the page.";

/**
 * `?stage`: the same conversation as on the main page with nothing on the screen but the
 * character. The key is typed here once and kept where the main page keeps it.
 */
export function StagePage() {
  const { setStoredToken, character, tokenReady, config, error, talking, starting, endedBy, engine, toggleConversation } =
    useConversation();
  const [draft, setDraft] = useState("");
  const [changingKey, setChangingKey] = useState(false);
  /** Pressed with a new key: the start waits until the page has taken the key in. */
  const [wanted, setWanted] = useState(false);
  /** The browser refused to store the key, so it lives only as long as this page. */
  const [forgetful, setForgetful] = useState(false);
  const hidden = useIdle(talking);
  useScreenOn(talking);

  useEffect(() => {
    if (!wanted || config.offline) return;
    setWanted(false);
    void toggleConversation();
  }, [wanted, config]);

  const asksForKey = tokenReady && (config.offline || changingKey);
  const start = async () => {
    const key = draft.trim();
    if (!asksForKey || (!key && !config.offline)) return void toggleConversation();
    if (!key) return;
    await saveToken(key).then(
      () => setForgetful(false),
      () => setForgetful(true),
    );
    setStoredToken(key);
    setDraft("");
    setChangingKey(false);
    setWanted(true);
  };

  const word = error ?? (endedBy === "agent" ? "The agent ended the conversation. Start again whenever you like." : null);

  return (
    <StageView character={character} hidden={hidden}>
      <p className="stage-word" role="status" data-failed={error !== null}>
        {word ?? (forgetful ? NOT_KEPT : !talking && engine === "deepgram" ? BACKUP_ENGINE_NOTICE : null)}
      </p>
      {talking ? (
        <button type="button" className="stage-end" onClick={() => void toggleConversation()}>
          End conversation
        </button>
      ) : (
        <form
          className="stage-start"
          onSubmit={(e) => {
            e.preventDefault();
            void start();
          }}
        >
          {asksForKey && (
            <input
              type="password"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-label="Access token"
              placeholder="Access token, vibe_…"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
            />
          )}
          <button type="submit" disabled={!tokenReady || starting || wanted || (config.offline && !draft.trim())}>
            {starting || wanted ? "Starting…" : "Start conversation"}
          </button>
          {/* Named as the messages about a rejected key call it. */}
          {!config.offline && (
            <button type="button" className="stage-settings" aria-expanded={changingKey} onClick={() => setChangingKey((v) => !v)}>
              Settings
            </button>
          )}
        </form>
      )}
    </StageView>
  );
}
