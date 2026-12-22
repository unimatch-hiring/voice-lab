import type { Shot } from "../camera";
import type { BodyPart } from "../rig/bodyPose";
import type { FacePart } from "./timeline";

/**
 * A number he knows. To teach him another one, write it next to the others and add it to
 * the list in `index.ts`: its card on the page comes with it.
 * It starts and ends standing at home (`STAND`); on top of that `body`
 * says where the body is at every moment and `face` what is added to the face.
 */
export interface Trick {
  /** One or two words for the card. */
  label: string;
  /** An SVG path drawn with a line, on a field of 24 by 24. */
  icon: string;
  seconds: number;
  body: (t: number) => BodyPart;
  face?: (t: number) => FacePart;
  /** Added to the face as it is, past the springs that give it weight: for a shake. */
  jolt?: (t: number) => FacePart;
  /** From here to there he is off balance: an interrupted trick still goes on to the second moment. */
  committed?: readonly [number, number];
  /** Where it is watched from: how much room it needs, and from which side. */
  shot?: (t: number) => Partial<Shot>;
}
