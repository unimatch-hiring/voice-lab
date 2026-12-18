import { useEffect, useId, useRef } from "react";
import { MOUTH_SPRITES } from "../lib/mouthFrames";

export function nextBlink(second: boolean, random = Math.random) {
  return {
    delay: second ? 130 + random() * 90 : 3000 + random() * 4000,
    close: 55 + random() * 25,
    hold: 20 + random() * 20,
    open: 90 + random() * 50,
    double: !second && random() < 0.05,
  };
}

export function CharacterEyes() {
  const id = useId();
  const upper = useRef<SVGGElement>(null);
  const lower = useRef<SVGGElement>(null);

  useEffect(() => {
    if (!window.matchMedia || !upper.current?.animate) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: ReturnType<typeof setTimeout>;
    let animations: Animation[] = [];

    function schedule(second = false, after = 0) {
      const blink = nextBlink(second);
      timer = setTimeout(() => {
        const duration = blink.close + blink.hold + blink.open;
        const slide = (lid: SVGGElement, distance: number) => {
          const away = 'translateY(' + distance + 'px)';
          return lid.animate([
            { transform: away, easing: "ease-in" },
            { transform: "none", offset: blink.close / duration },
            { transform: "none", offset: (blink.close + blink.hold) / duration, easing: "ease-out" },
            { transform: away },
          ], duration);
        };
        animations = [slide(upper.current!, -17), slide(lower.current!, 9)];
        schedule(blink.double, duration);
      }, after + blink.delay);
    }

    function stop() {
      clearTimeout(timer);
      animations.forEach((animation) => animation.cancel());
    }
    function restart() {
      stop();
      if (!reduced.matches && !document.hidden) schedule();
    }
    restart();
    reduced.addEventListener("change", restart);
    document.addEventListener("visibilitychange", restart);
    return () => {
      stop();
      reduced.removeEventListener("change", restart);
      document.removeEventListener("visibilitychange", restart);
    };
  }, []);

  // Slide the fur immediately above and below each eye into its socket. The
  // iris stays at full size behind the lids, even halfway through the blink.
  const rest = import.meta.env.BASE_URL + MOUTH_SPRITES.rest;
  return (
    <svg className="character-eyes" aria-hidden="true" viewBox="0 0 384 384">
      <defs>
        <clipPath id={id + "-eyes"}>
          <path d="M142 140 Q154 124 168 138 Q169 151 155 151 Q144 151 142 140
                   M216 139 Q229 124 242 139 Q242 150 229 151 Q217 151 216 139" />
        </clipPath>
        <clipPath id={id + "-lower"}>
          <path d="M139 139 Q155 149 169 140 H215 Q230 149 245 139 V160H139Z" />
        </clipPath>
        <clipPath id={id + "-lid"}>
          <path d="M139 120H245V140 Q230 150 215 141 H169 Q155 150 139 140Z" />
        </clipPath>
      </defs>
      <g clipPath={'url(#' + id + '-eyes)'}>
        <g ref={lower} transform="translate(0 9)" clipPath={'url(#' + id + '-lower)'}>
          <image href={rest} width="384" height="384" y="-10" />
        </g>
        <g ref={upper} transform="translate(0 -17)" clipPath={'url(#' + id + '-lid)'}>
          <image href={rest} width="384" height="384" transform="translate(0 -122) scale(1 2)" />
        </g>
      </g>
    </svg>
  );
}
