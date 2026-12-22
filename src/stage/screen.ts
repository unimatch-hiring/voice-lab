import { useEffect, useState } from "react";

/** The controls stay this long after the last touch or move of the mouse. */
export const IDLE_MS = 3000;

const SIGNS_OF_LIFE = ["pointermove", "pointerdown", "keydown", "focusin"] as const;

/** True while `watching` and nobody has touched anything for a while. */
export function useIdle(watching: boolean): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if (!watching) return;
    let timer = 0;
    const awake = () => {
      setIdle(false);
      clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    awake();
    for (const sign of SIGNS_OF_LIFE) window.addEventListener(sign, awake);
    return () => {
      clearTimeout(timer);
      setIdle(false);
      for (const sign of SIGNS_OF_LIFE) window.removeEventListener(sign, awake);
    };
  }, [watching]);
  return watching && idle;
}

/**
 * Keeps the screen on while `on`: a phone would lock in the middle of a conversation nobody
 * touches it for. The browser drops the lock with the tab, so it is asked for again on return.
 */
export function useScreenOn(on: boolean): void {
  useEffect(() => {
    if (!on || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let over = false;
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const got = await navigator.wakeLock.request("screen");
        if (over) void got.release();
        else lock = got;
      } catch {
        // Refused, say on a low battery: the conversation goes on with the usual screen timeout.
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      over = true;
      document.removeEventListener("visibilitychange", ask);
      void lock?.release();
    };
  }, [on]);
}

/** Lets the page reach under the notch and paints the browser around it; other pages keep theirs. */
export function useWholeScreen(): void {
  useEffect(() => {
    const viewport = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    const before = viewport?.content;
    if (viewport) viewport.content = `${before}, viewport-fit=cover`;
    const theme = document.createElement("meta");
    theme.name = "theme-color";
    theme.content = "#0b0d10";
    document.head.append(theme);
    document.documentElement.classList.add("on-stage");
    return () => {
      if (viewport && before !== undefined) viewport.content = before;
      theme.remove();
      document.documentElement.classList.remove("on-stage");
    };
  }, []);
}
