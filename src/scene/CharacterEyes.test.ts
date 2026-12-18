import { expect, test } from "vitest";
import { nextBlink } from "./CharacterEyes";

test("blink timing varies, with a quicker close than return", () => {
  expect(nextBlink(false, () => 1)).toEqual({
    delay: 7000, close: 80, hold: 40, open: 140, double: false,
  });
  expect(nextBlink(false, () => 0)).toEqual({
    delay: 3000, close: 55, hold: 20, open: 90, double: true,
  });
});

test("only a rare first blink can schedule one quick follow-up", () => {
  expect(nextBlink(false, () => 0.05).double).toBe(false);
  expect(nextBlink(true, () => 0)).toMatchObject({ delay: 130, double: false });
});
