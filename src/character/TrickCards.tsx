import { useSyncExternalStore, type CSSProperties } from "react";
import type { Request, Show } from "./show";
import { TRICK_NAMES, TRICKS } from "./tricks";
import "./trick-cards.css";

/** A die. */
const ANY_ICON = "M7 4h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3M8.5 8.5v.01M15.5 8.5v.01M12 12v.01M8.5 15.5v.01M15.5 15.5v.01";

const CARDS: readonly { request: Request; label: string; icon: string }[] = [
  ...TRICK_NAMES.map((name) => ({ request: name, label: TRICKS[name].label, icon: TRICKS[name].icon })),
  { request: "any", label: "Random", icon: ANY_ICON },
];

/**
 * A card for every trick he knows, and one that leaves it to him. The one that is on is lit,
 * and pressing it again ends it.
 */
export function TrickCards({ show }: { show: Show }) {
  const { ready, playing, next } = useSyncExternalStore(show.watch, show.read);
  return (
    <div className="trick-cards" role="group" aria-label="Tricks">
      {CARDS.map(({ request, label, icon }) => {
        const on = request !== "any" && (playing === request || (playing === null && next === request));
        const running = playing !== null && playing === request;
        return (
          <button
            key={request}
            type="button"
            className="trick-card"
            aria-pressed={on}
            data-running={running}
            disabled={!ready}
            style={running ? ({ "--trick-length": `${TRICKS[playing].seconds}s` } as CSSProperties) : undefined}
            onClick={() => (on ? show.stop() : show.play(request))}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d={icon} />
            </svg>
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}
