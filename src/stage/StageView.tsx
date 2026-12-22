import { useEffect, useMemo, useRef, type ComponentProps, type ReactNode } from "react";
import { Character } from "../character/Character";
import { Show } from "../character/show";
import { TrickCards } from "../character/TrickCards";
import { useWholeScreen } from "./screen";
import "../scene/tokens.css";
import "./stage.css";

/** The character over the whole window, and a few controls that may step out of the way. */
export function StageView({
  character,
  hidden = false,
  children,
}: {
  character: Omit<ComponentProps<typeof Character>, "show" | "wholeWindow" | "covered">;
  /** The controls are faded out; any touch brings them back before it can press one. */
  hidden?: boolean;
  children: ReactNode;
}) {
  const show = useMemo(() => new Show(), []);
  const controls = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  useWholeScreen();

  useEffect(() => {
    const measure = () => {
      const { offsetWidth, offsetHeight } = controls.current!;
      // On a phone on its side they stand beside him and cover nothing.
      height.current = offsetWidth > innerWidth * 0.7 ? offsetHeight : 0;
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const sizes = new ResizeObserver(measure);
    sizes.observe(controls.current!);
    return () => sizes.disconnect();
  }, []);
  return (
    <main className="stage-page" data-idle={hidden} aria-label="voice-lab">
      <Character {...character} show={show} wholeWindow covered={() => height.current} />
      <div className="stage-controls" ref={controls}>
        <TrickCards show={show} />
        {children}
      </div>
    </main>
  );
}
