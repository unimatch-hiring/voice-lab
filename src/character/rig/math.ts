export type Vec3 = readonly [number, number, number];
/** x, y, z, w */
export type Quat = readonly [number, number, number, number];

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: Vec3): Vec3 => scale(a, 1 / (length(a) || 1));
export const lerp3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
/** The part of `a` square to the unit vector `n`, as a unit vector. */
export const square = (a: Vec3, n: Vec3): Vec3 => unit(sub(a, scale(n, dot(a, n))));

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const mul = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];

export const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

export function about(axis: Vec3, angle: number): Quat {
  const s = Math.sin(angle / 2);
  return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(angle / 2)];
}

const X: Vec3 = [1, 0, 0];
const Y: Vec3 = [0, 1, 0];
const Z: Vec3 = [0, 0, 1];
/** Turn about y, then nod about x (+ forward), then tilt about z (+ clockwise on screen). */
export const euler = (turn: number, nod: number, tilt: number): Quat =>
  mul(mul(about(Y, turn), about(X, nod)), about(Z, -tilt));

export function rotate(q: Quat, v: Vec3): Vec3 {
  const u: Vec3 = [q[0], q[1], q[2]];
  const t = scale(cross(u, v), 2);
  return add(add(v, scale(t, q[3])), cross(u, t));
}

/** Shortest way from a to b, normalised. */
export function blend(a: Quat, b: Quat, t: number): Quat {
  const sign = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const q = [0, 1, 2, 3].map((i) => a[i] * (1 - t) + b[i] * t * sign);
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

/** The shortest rotation from one unit vector to another. */
export function carry(from: Vec3, to: Vec3): Quat {
  const axis = cross(from, to);
  const w = 1 + dot(from, to);
  // Straight back there is no shortest way; any will do, as long as it is a number.
  if (w < 1e-4) return [1, 0, 0, 0];
  const l = Math.hypot(axis[0], axis[1], axis[2], w);
  return [axis[0] / l, axis[1] / l, axis[2] / l, w / l];
}

/** Rotation whose columns are the given orthonormal axes. */
export function fromAxes(x: Vec3, y: Vec3, z: Vec3): Quat {
  const trace = x[0] + y[1] + z[2];
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2;
    return [s / 4, (x[1] + y[0]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2;
    return [(x[1] + y[0]) / s, s / 4, (y[2] + z[1]) / s, (z[0] - x[2]) / s];
  }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
  return [(z[0] + x[2]) / s, (y[2] + z[1]) / s, s / 4, (x[1] - y[0]) / s];
}

/** Rotation that carries one pair of directions onto another; the first of each pair is kept exactly. */
export function between(from: Vec3, fromSide: Vec3, to: Vec3, toSide: Vec3): Quat {
  const frame = (a: Vec3, b: Vec3) => {
    const x = unit(a);
    const y = square(b, x);
    return fromAxes(x, y, cross(x, y));
  };
  return mul(frame(to, toSide), conjugate(frame(from, fromSide)));
}

/**
 * Where the middle joint of a two-bone limb goes, and where its end really gets to: a target
 * out of reach is not reached. The joint bends towards `pole`. The last `give` of the reach
 * is only ever approached: a limb that snaps straight makes its middle joint jump.
 */
export function bendLimb(root: Vec3, target: Vec3, first: number, second: number, pole: Vec3, give = 0) {
  const way = sub(target, root);
  const reach = (first + second) * 0.9985;
  const wanted = length(way);
  const near = reach - give;
  const eased = give > 0 && wanted > near ? near + give * (1 - Math.exp((near - wanted) / give)) : wanted;
  const far = clamp(eased, Math.abs(first - second) + 0.02, reach);
  const along = unit(way);
  const share = (first * first - second * second + far * far) / (2 * far);
  const out = Math.sqrt(Math.max(first * first - share * share, 0));
  const side = square(pole, along);
  return {
    middle: add(root, add(scale(along, share), scale(side, out))),
    end: add(root, scale(along, far)),
    /** Axis the joint turns about, the same way round whatever the bend. */
    hinge: cross(along, side),
  };
}
