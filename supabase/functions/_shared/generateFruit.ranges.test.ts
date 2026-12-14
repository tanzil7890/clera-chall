import { assertEquals } from "std/assert";
import { generateFruit } from "./generateFruit.ts";

/**
 * Regression test for a fault in the original generator: for a fruit at the
 * edge of the size or weight span it could produce a wish such as
 * `{ min: 50, max: 40 }`, which no partner can satisfy. It affected about one
 * fruit in 13,000 — rare enough to pass review, frequent enough to fail the
 * 100-fruit structure test in roughly 0.75% of runs.
 *
 * The bounds below mirror SIZE_MIN/MAX and WEIGHT_MIN/MAX in generateFruit.ts.
 */
const BOUNDS = {
  size: { min: 2, max: 14 },
  weight: { min: 50, max: 350 },
} as const;

Deno.test("generated ranges are never impossible and stay inside the valid span", () => {
  const faults: string[] = [];
  for (let i = 0; i < 60_000; i++) {
    const fruit = generateFruit(i % 2 === 0 ? "apple" : "orange");
    for (const key of ["size", "weight"] as const) {
      const range = fruit.preferences[key];
      if (!range) continue;
      const { min, max } = range;
      const crossed = min !== undefined && max !== undefined && min > max;
      const outside = [min, max].some((bound) =>
        bound !== undefined &&
        (bound < BOUNDS[key].min || bound > BOUNDS[key].max)
      );
      if (crossed || outside) {
        faults.push(
          `${fruit.type} ${key}=${fruit.attributes[key]} wants ${
            JSON.stringify(range)
          }`,
        );
      }
    }
  }
  assertEquals(faults, []);
});
