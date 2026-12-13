import { assertAlmostEquals, assertEquals } from "std/assert";
import type { FruitAttributes } from "../generateFruit.ts";
import {
  DEFAULT_SCORING,
  mutualScore,
  rangeSatisfaction,
  scorePreferences,
  shineSatisfaction,
} from "./score.ts";

const attributes = (
  overrides: Partial<FruitAttributes> = {},
): FruitAttributes => ({
  size: 7,
  weight: 180,
  hasStem: true,
  hasLeaf: false,
  hasWorm: false,
  shineFactor: "shiny",
  hasChemicals: false,
  ...overrides,
});

Deno.test("no preferences are satisfied by anyone", () => {
  assertEquals(scorePreferences({}, attributes()), { score: 1, criteria: [] });
});

Deno.test("all preferences met scores 1", () => {
  const result = scorePreferences(
    {
      size: { min: 5, max: 10 },
      hasWorm: false,
      shineFactor: ["shiny", "extraShiny"],
    },
    attributes(),
  );
  assertEquals(result.score, 1);
  assertEquals(result.criteria.map((criterion) => criterion.outcome), [
    "met",
    "met",
    "met",
  ]);
});

Deno.test("range bounds are inclusive and open-ended ranges work", () => {
  assertEquals(rangeSatisfaction(5, { min: 5, max: 10 }, 2), 1);
  assertEquals(rangeSatisfaction(10, { min: 5, max: 10 }, 2), 1);
  assertEquals(rangeSatisfaction(100, { min: 5 }, 2), 1);
  assertEquals(rangeSatisfaction(1, { max: 10 }, 2), 1);
});

Deno.test("a near miss on a range earns partial credit, a far miss none", () => {
  assertAlmostEquals(rangeSatisfaction(11, { max: 10 }, 2), 0.5);
  assertEquals(rangeSatisfaction(12, { max: 10 }, 2), 0);
  assertEquals(rangeSatisfaction(1, { min: 5 }, 2), 0);
  const result = scorePreferences(
    { size: { max: 6 } },
    attributes({ size: 7 }),
  );
  assertEquals(result.criteria[0].outcome, "partial");
  assertAlmostEquals(result.score, 0.5);
});

Deno.test("boolean preferences match exactly", () => {
  assertEquals(
    scorePreferences({ hasStem: true }, attributes({ hasStem: true })).score,
    1,
  );
  assertEquals(
    scorePreferences({ hasStem: true }, attributes({ hasStem: false })).score,
    0,
  );
  assertEquals(
    scorePreferences({ hasStem: false }, attributes({ hasStem: false })).score,
    1,
  );
});

Deno.test("shine accepts a single value or a list, with partial credit one step away", () => {
  assertEquals(shineSatisfaction("shiny", "shiny", 0.5), 1);
  assertEquals(shineSatisfaction("shiny", ["dull", "shiny"], 0.5), 1);
  assertEquals(shineSatisfaction("neutral", "shiny", 0.5), 0.5);
  assertEquals(shineSatisfaction("dull", "shiny", 0.5), 0);
  assertEquals(shineSatisfaction("dull", "extraShiny", 0.5), 0);
});

Deno.test("an unknown attribute is neutral, not a failure", () => {
  const result = scorePreferences(
    { hasWorm: false },
    attributes({ hasWorm: null }),
  );
  assertEquals(result.criteria[0].outcome, "unknown");
  assertEquals(result.score, DEFAULT_SCORING.unknownSatisfaction);
});

Deno.test("weights make a worm hurt more than a missing leaf", () => {
  const wormy = scorePreferences(
    { hasWorm: false, hasLeaf: true },
    attributes({ hasWorm: true, hasLeaf: true }),
  );
  const leafless = scorePreferences(
    { hasWorm: false, hasLeaf: true },
    attributes({ hasWorm: false, hasLeaf: false }),
  );
  assertAlmostEquals(wormy.score, 1 / 3, 1e-4);
  assertAlmostEquals(leafless.score, 2 / 3, 1e-4);
});

Deno.test("mutual score is symmetric and punishes one-sided matches", () => {
  assertEquals(mutualScore(1, 1), 1);
  assertEquals(mutualScore(1, 0), 0);
  assertEquals(mutualScore(0, 0), 0);
  assertEquals(mutualScore(0.9, 0.3), mutualScore(0.3, 0.9));
  // Harmonic mean (0.45) sits below the arithmetic mean (0.6).
  assertAlmostEquals(mutualScore(0.9, 0.3), 0.45);
});

Deno.test("scores always stay within [0, 1]", () => {
  const extremes = attributes({
    size: 14,
    weight: 350,
    shineFactor: "dull",
    hasWorm: true,
  });
  const { score, criteria } = scorePreferences(
    {
      size: { max: 2 },
      weight: { max: 50 },
      shineFactor: "extraShiny",
      hasWorm: false,
    },
    extremes,
  );
  assertEquals(score, 0);
  for (const criterion of criteria) {
    assertEquals(
      criterion.satisfaction >= 0 && criterion.satisfaction <= 1,
      true,
    );
  }
});
