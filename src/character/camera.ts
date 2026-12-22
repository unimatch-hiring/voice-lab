import { cross, sub, unit, type Vec3 } from "./rig/math";

/** What the frame shows: its middle, and how much of the character's plane fits in it. */
export interface Shot {
  x: number;
  y: number;
  height: number;
  /** At least this much has to fit across; a narrow screen steps back for it. */
  width: number;
  /** Walked around him to the viewer's right, radians. */
  orbit: number;
}

export interface View {
  /** Column-major world to clip. */
  matrix: Float32Array;
  eye: Vec3;
  /** Column-major: screen position to a direction in the world. */
  ray: Float32Array;
  /** World units a pixel covers at the character. */
  pixel: number;
}

/** The lens of the portrait: long enough to flatter a muzzle. */
const FOCAL = 5.27;
/** How far above its aim the camera stands, a share of the distance: enough to see the floor. */
const RISE = 0.115;
const NEAR = 4;
const FAR = 40;

/** `covered` is the share of the frame, from below, that something lies over: the shot fits above it. */
export function look(shot: Shot, width: number, height: number, covered = 0): View {
  const aspect = width / height;
  const tall = Math.max(shot.height / (1 - covered), shot.width / aspect);
  const y = shot.y - (tall * covered) / 2;
  const distance = (tall / 2) * FOCAL;
  const target: Vec3 = [shot.x, y, 0];
  // Close to the face the camera comes down to its level.
  const rise = RISE * Math.min(1, Math.max(0.25, (tall - 2.4) / 3));
  const eye: Vec3 = [shot.x + Math.sin(shot.orbit) * distance, y + distance * rise, Math.cos(shot.orbit) * distance];
  const forward = unit(sub(target, eye));
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const matrix = project(right, up, forward, eye, FOCAL / aspect, FOCAL, NEAR, FAR);
  const [w, h] = [aspect / FOCAL, 1 / FOCAL];
  return {
    matrix,
    eye,
    ray: new Float32Array([right[0] * w, right[1] * w, right[2] * w, up[0] * h, up[1] * h, up[2] * h, ...forward]),
    pixel: tall / height,
  };
}

function project(right: Vec3, up: Vec3, forward: Vec3, eye: Vec3, fx: number, fy: number, near: number, far: number): Float32Array {
  const at = (axis: Vec3) => -(axis[0] * eye[0] + axis[1] * eye[1] + axis[2] * eye[2]);
  const a = (far + near) / (far - near);
  const b = (-2 * far * near) / (far - near);
  const [tx, ty, tz] = [at(right), at(up), at(forward)];
  return new Float32Array([
    right[0] * fx, up[0] * fy, forward[0] * a, forward[0],
    right[1] * fx, up[1] * fy, forward[1] * a, forward[1],
    right[2] * fx, up[2] * fy, forward[2] * a, forward[2],
    tx * fx, ty * fy, tz * a + b, tz,
  ]);
}

/** The key light's own flat view of everything within `reach` of a point. */
export function lookFromLight(towards: Vec3, centre: Vec3, reach: number): Float32Array {
  const forward = unit([-towards[0], -towards[1], -towards[2]]);
  const right = unit(cross(forward, [0, 1, 0]));
  const up = cross(right, forward);
  const k = 1 / reach;
  const at = (axis: Vec3) => -(axis[0] * centre[0] + axis[1] * centre[1] + axis[2] * centre[2]) * k;
  return new Float32Array([
    right[0] * k, up[0] * k, forward[0] * k, 0,
    right[1] * k, up[1] * k, forward[1] * k, 0,
    right[2] * k, up[2] * k, forward[2] * k, 0,
    at(right), at(up), at(forward), 1,
  ]);
}
