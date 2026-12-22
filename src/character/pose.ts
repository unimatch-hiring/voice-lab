/**
 * Everything the renderer needs to know about one instant of the character.
 *
 * The performer (`performer.ts`) writes it, the renderer (`renderer.ts`) reads it, and
 * nothing else passes between the two: a pose can be asserted on without WebGL, and a
 * drawing can be checked without a conversation.
 *
 * Angles are radians. "Left" and "right" are the viewer's, as x runs on screen.
 */
export interface Pose {
  /** Head on the neck: turn (+ towards viewer's right), nod (+ down), tilt (+ clockwise). */
  yaw: number;
  pitch: number;
  roll: number;
  /** Head moving towards the viewer, in head-widths, and the neck stretching up. */
  push: number;
  crane: number;

  /** Torso: weight shifted sideways, turn, lean, and each shoulder on its own. */
  sway: number;
  twist: number;
  lean: number;
  shoulderL: number;
  shoulderR: number;
  /** Lungs, 0 empty … 1 full. */
  breath: number;

  /** Mouth: jaw drop 0…1, then lip shapes, each 0…1. */
  jaw: number;
  round: number;
  wide: number;
  upperLip: number;
  /** Lips pressed together, or the lower one tucked under the teeth. */
  press: number;
  smileL: number;
  smileR: number;

  /** Eyelids, 0 shut … 1 open at rest; slightly above 1 is wide. */
  lidL: number;
  lidR: number;
  /** Lower lid pushed up by the cheek, 0…1. */
  squint: number;
  gazeX: number;
  gazeY: number;
  pupil: number;

  /** Brows, -1 lowered … 1 raised. */
  browInL: number;
  browOutL: number;
  browInR: number;
  browOutR: number;

  /** Ears: swivel (+ outwards), fold (+ back and down). */
  earSwivelL: number;
  earFoldL: number;
  earSwivelR: number;
  earFoldR: number;

  sniff: number;
  /** Brightness of the suit's lights, 1 at rest. */
  glow: number;
  /** Fur lagging behind the head, world units. */
  dragX: number;
  dragY: number;
  dragZ: number;
}

export const REST: Readonly<Pose> = {
  yaw: 0, pitch: 0, roll: 0, push: 0, crane: 0,
  sway: 0, twist: 0, lean: 0, shoulderL: 0, shoulderR: 0, breath: 0.3,
  jaw: 0, round: 0, wide: 0, upperLip: 0, press: 0, smileL: 0.25, smileR: 0.25,
  lidL: 1, lidR: 1, squint: 0.1, gazeX: 0, gazeY: 0, pupil: 0.45,
  browInL: 0, browOutL: 0, browInR: 0, browOutR: 0,
  earSwivelL: 0, earFoldL: 0, earSwivelR: 0, earFoldR: 0,
  sniff: 0, glow: 1, dragX: 0, dragY: 0, dragZ: 0,
};
