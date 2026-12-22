import { add, cross, dot, length, lerp3, rotate, scale, square, sub, unit, about, mul, type Vec3 } from "./math";
import { apply, FLOOR, JOINT, type Rigid } from "./skeleton";

export const TAIL_NODES = 10;

/** The tail at ease, from its root: behind the leg, then out to the side and up. */
const SHAPE: readonly Vec3[] = [
  [0, 0, 0],
  [0.05, -0.16, -0.17],
  [0.14, -0.37, -0.29],
  [0.29, -0.58, -0.34],
  [0.50, -0.74, -0.33],
  [0.75, -0.78, -0.29],
  [0.97, -0.68, -0.25],
  [1.12, -0.48, -0.22],
  [1.18, -0.23, -0.20],
  [1.14, 0.01, -0.19],
];
const LINKS = SHAPE.slice(1).map((p, i) => length(sub(p, SHAPE[i])));

const STEP_S = 1 / 120;
/** Speed kept over one step: air on a lot of fur. */
const KEEP = 0.965;
const FALL = -0.0009;
/** How hard each node is pulled to its place, per step: the root holds, the tip follows. */
const pull = (i: number) => 0.085 * Math.pow(1 - i / TAIL_NODES, 1.6) + 0.006;
const THICK = 0.16;

/**
 * A chain with weight. The muscles only ask for a shape; what the tail does on a jump, a
 * turn or a stop follows from where its root has been.
 */
export class Tail {
  readonly nodes: Vec3[];
  /** One direction square to the chain at each node, carried along it without twisting. */
  readonly sides: Vec3[] = SHAPE.map(() => [1, 0, 0]);
  private before: Vec3[];
  private left = 0;
  private root: Rigid;

  constructor(hips: Rigid) {
    this.root = hips;
    this.nodes = SHAPE.map((_, i) => this.wanted(i, hips, 0, 0));
    this.before = [...this.nodes];
    this.frame();
  }

  update(dt: number, hips: Rigid, up: number, side: number): void {
    const from = this.root;
    const start = this.left;
    this.left += dt;
    const steps = Math.floor(this.left / STEP_S);
    for (let k = 1; k <= steps; k++) {
      // The root moves smoothly between two frames, or each frame would be a kick.
      const share = Math.min(1, Math.max(0, (k * STEP_S - start) / Math.max(dt, 1e-6)));
      this.step(from, hips, share, up, side);
    }
    this.left -= steps * STEP_S;
    this.root = hips;
    this.nodes[0] = apply(hips, JOINT.tail);
    this.frame();
  }

  private wanted(i: number, hips: Rigid, up: number, side: number): Vec3 {
    const s = i / (TAIL_NODES - 1);
    const lift = mul(about([0, 1, 0], side * (0.35 + 0.65 * s)), about([0, 0, 1], up * (0.4 + 0.6 * s)));
    return apply(hips, add(JOINT.tail, rotate(lift, SHAPE[i])));
  }

  private step(from: Rigid, to: Rigid, share: number, up: number, side: number): void {
    const { nodes, before } = this;
    nodes[0] = lerp3(apply(from, JOINT.tail), apply(to, JOINT.tail), share);
    for (let i = 1; i < TAIL_NODES; i++) {
      const goal = lerp3(this.wanted(i, from, up, side), this.wanted(i, to, up, side), share);
      const speed = scale(sub(nodes[i], before[i]), KEEP);
      before[i] = nodes[i];
      nodes[i] = add(add(add(nodes[i], speed), [0, FALL, 0]), scale(sub(goal, nodes[i]), pull(i)));
    }
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 1; i < TAIL_NODES; i++) {
        const way = sub(nodes[i], nodes[i - 1]);
        const off = way[1] === 0 && length(way) === 0 ? 0 : 1 - LINKS[i - 1] / length(way);
        const fix = scale(way, off);
        if (i === 1) {
          nodes[1] = sub(nodes[1], fix);
        } else {
          nodes[i - 1] = add(nodes[i - 1], scale(fix, 0.35));
          nodes[i] = sub(nodes[i], scale(fix, 0.65));
        }
        if (nodes[i][1] < FLOOR + THICK) nodes[i] = [nodes[i][0], FLOOR + THICK, nodes[i][2]];
      }
    }
  }

  private frame(): void {
    const { nodes, sides } = this;
    let side: Vec3 = [1, 0, 0];
    for (let i = 0; i < TAIL_NODES; i++) {
      const along = unit(sub(nodes[Math.min(i + 1, TAIL_NODES - 1)], nodes[Math.max(i - 1, 0)]));
      if (i === 0 && Math.abs(dot(side, along)) > 0.9) side = cross(along, [0, 1, 0]);
      side = square(side, along);
      sides[i] = side;
    }
  }
}
