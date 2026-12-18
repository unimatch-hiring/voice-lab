import type { Ref } from "react";

// Trace the blue inlays in the 384 px sprite. Translucent strokes give the
// edges a little spill without filtering or repainting the whole portrait.
function Inlay({ path }: { path: string }) {
  return (
    <>
      <path d={path} stroke="#23bdff" strokeWidth="21" opacity=".12" />
      <path d={path} stroke="#4cdfff" strokeWidth="11" opacity=".34" />
      <path d={path} stroke="#ceffff" strokeWidth="4" />
    </>
  );
}

export function CharacterLighting({ ref }: { ref: Ref<SVGSVGElement> }) {
  return (
    <svg ref={ref} className="character-lights" viewBox="0 0 384 384" aria-hidden="true"
      fill="none" strokeLinecap="round">
      <g className="collar">
        <Inlay path="M129 217 Q122 224 124 232 M256 217 Q263 224 261 232
                     M141 262 L154 270 M243 262 L231 270" />
      </g>
      <g className="chest">
        <Inlay path="M115 341 L139 364 M270 341 L246 364" />
      </g>
    </svg>
  );
}
