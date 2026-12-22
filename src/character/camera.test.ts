import { expect, test } from "vitest";
import { look, type Shot } from "./camera";
import type { Vec3 } from "./rig/math";

const shot: Shot = { x: 0, y: -1.2, height: 5.4, width: 3.3, orbit: 0 };

/** Where a point lands on the frame: 0 is its left or bottom edge, 1 the right or the top. */
function onFrame({ matrix: m }: ReturnType<typeof look>, [x, y, z]: Vec3): [number, number] {
  const row = (i: number) => m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12];
  return [(row(0) / row(3) + 1) / 2, (row(1) / row(3) + 1) / 2];
}

const FEET: Vec3 = [0, -3.6, 0];
const EARS: Vec3 = [0, 1.25, 0];

test.each([[1440, 900, 0.17], [1920, 1080, 0.15], [390, 844, 0.2], [844, 390, 0]])(
  "at %i×%i he stands above the controls, whole", (width, height, covered) => {
    const view = look(shot, width, height, covered);
    expect(onFrame(view, FEET)[1]).toBeGreaterThan(covered);
    expect(onFrame(view, EARS)[1]).toBeLessThan(1);
    expect(onFrame(view, [-shot.width / 2, -1.2, 0])[0]).toBeGreaterThan(-0.001);
  },
);

test("with nothing over the frame the shot is in its middle", () => {
  const [x, y] = onFrame(look(shot, 1000, 1000), [0, shot.y, 0]);
  expect(x).toBeCloseTo(0.5);
  expect(y).toBeCloseTo(0.5);
});
