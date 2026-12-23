import { useMemo, useState } from "react";
import { BACKUP_ENGINE_NOTICE } from "./lib/engine";
import { OFFLINE_NOTICE } from "./lib/safety/useSafety";
import { saveToken } from "./lib/tokenStore";
import { useConversation } from "./lib/useConversation";
import { Waterfall } from "./scene/Waterfall";
import { StageBreakdown } from "./scene/StageBreakdown";
import { Transcript } from "./scene/Transcript";
import { Character } from "./character/Character";
import { Show } from "./character/show";
import { TrickCards } from "./character/TrickCards";
import "./scene/tokens.css";

export function App() {
  const {
    character,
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
    monitoring,
    endedBy,
    recording,
    savedAs,
    engine,
    toggleConversation,
  } = useConversation();
  const show = useMemo(() => new Show(), []);
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <main className="shell shell-stage">
      <header className="masthead">
        <h1>voice-lab</h1>
        <p>
          Start talking and it answers back. Every stage of the pipeline reports the
          milliseconds it actually took, and the character articulates the reply from the
          real loudness of the voice you are hearing.
        </p>
      </header>

      <section className="panel">
        <div className="panel-head">
          <span className="mode" data-live={!config.offline}>
            {config.offline ? "no token" : "live"}
          </span>
          <span className="spacer" />
          <span>window 6s</span>
          {/* With no token the gate is open anyway, so the toggle would move nothing. */}
          {!config.offline && (
            <button
              type="button"
              className="settings-toggle"
              aria-expanded={settingsOpen}
              onClick={() => setSettingsOpen((v) => !v)}
            >
              {settingsOpen ? "close" : "settings"}
            </button>
          )}
        </div>

        {/* Without a token nothing runs, so the field is on screen, not behind the toggle. */}
        {tokenReady && (config.offline || settingsOpen) && (
          <TokenGate
            token={storedToken}
            onChange={(next) => {
              setStoredToken(next);
              setSettingsOpen(false);
            }}
          />
        )}

        <div className="panel-body">
          {engine === "deepgram" && (
            <p className="engine-notice" role="status">
              {BACKUP_ENGINE_NOTICE}
            </p>
          )}

          {monitoring === "offline" && (
            <p className="engine-notice" role="status">
              {OFFLINE_NOTICE}
            </p>
          )}

          <div className="transport">
            <button
              className="talk"
              data-talking={talking}
              onClick={toggleConversation}
              disabled={config.offline || starting || ending}
            >
              {ending ? "Ending…" : talking ? "End conversation" : "Start conversation"}
            </button>
            <span className="hint">
              {config.offline
                ? "Paste the access token above to start talking."
                : talking
                  ? "Listening. Just speak; pauses end your turn."
                  : endedBy === "agent"
                    ? "The agent ended the conversation. Start again whenever you like."
                    : "Step 2 — press it, allow the microphone, then just talk."}
            </span>
          </div>

          {recording && (
            <p className="hint">
              {talking
                ? "Recording. The conversation downloads as a fixture when it ends."
                : (savedAs ?? "Fixture recording is on for this tab.")}
            </p>
          )}

          <p className="status-line">{error}</p>

          <div className="run run-stage">
            <div className="run-character">
              <Character {...character} show={show} />
              <TrickCards show={show} />
            </div>
            <div className="run-left">
              <Waterfall bus={bus} />
              <Transcript bus={bus} />
            </div>
          </div>

          <StageBreakdown metrics={metrics} />
        </div>
      </section>

    </main>
  );
}

/**
 * Settings, folded away behind the header toggle: the token that unlocks live mode,
 * plus the two audio knobs that decide when a turn ends. Both matter in practice —
 * room noise differs, and a threshold tuned in a quiet room clips words in a loud one.
 */
function TokenGate({
  token,
  onChange,
}: {
  token: string;
  onChange: (next: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <div className="settings" data-gate={!token}>
      {token ? (
        <div className="settings-block">
          <p className="settings-state">
            Token saved. Press “Start conversation” below and allow the microphone.
          </p>
          <button
            type="button"
            className="settings-secondary"
            onClick={async () => {
              await saveToken("");
              onChange("");
            }}
          >
            Forget token
          </button>
        </div>
      ) : (
        <form
          className="settings-block"
          onSubmit={async (e) => {
            e.preventDefault();
            const next = draft.trim();
            if (!next) return;
            setSaving(true);
            await saveToken(next);
            onChange(next);
            setSaving(false);
            setDraft("");
          }}
        >
          <label htmlFor="token">Step 1 — paste your access token</label>
          <div className="settings-row">
            <input
              id="token"
              type="password"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="vibe_…"
              // No autoComplete: this is not the user's own password, no reason to
              // offer it to password managers.
              autoComplete="off"
              spellCheck={false}
            />
            <button type="submit" disabled={saving || !draft.trim()}>
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
          <p className="settings-hint">
            The token came with your invite. Stored encrypted in this browser, so you
            paste it once.
          </p>
        </form>
      )}


    </div>
  );
}
