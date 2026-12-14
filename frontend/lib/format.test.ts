import { test } from "node:test";
import assert from "node:assert/strict";
import {
  describeAttribute,
  describeWish,
  formatCompact,
  formatDuration,
  formatPercent,
  percent,
  shortFruitId,
} from "./format.ts";
import type { FruitAttributes } from "./types.ts";

const attributes: FruitAttributes = {
  size: 5.7,
  weight: 155.4,
  hasStem: true,
  hasLeaf: false,
  hasWorm: null,
  shineFactor: "extraShiny",
  hasChemicals: false,
};

test("percent rounds a 0..1 score", () => {
  assert.equal(percent(0.8571), 86);
  assert.equal(formatPercent(0.2332), "23%");
  assert.equal(formatPercent(1), "100%");
  assert.equal(formatPercent(null), "—");
});

test("fruit ids are shortened the same way the matchmaker names them", () => {
  assert.equal(shortFruitId("fruit:seed_orange_07"), "seed_orange_07");
  assert.equal(
    shortFruitId("fruit:apple_86b16c4c194f4dfea788f1035c19940a"),
    "apple_86b16c4c",
  );
  assert.equal(shortFruitId("orange_1c4c2f1cdbf24e6fb0ce38c3b4d362b8"), "orange_1c4c2f1c");
});

test("durations and large counts are compact", () => {
  assert.equal(formatDuration(20), "20 ms");
  assert.equal(formatDuration(4684), "4.7 s");
  assert.equal(formatDuration(null), "—");
  assert.equal(formatCompact(1284), "1,284");
  assert.equal(formatCompact(55554), "55.6K");
});

test("attributes read as plain words, including unknown", () => {
  assert.equal(describeAttribute("size", attributes), "size 5.7");
  assert.equal(describeAttribute("weight", attributes), "155.4 g");
  assert.equal(describeAttribute("hasStem", attributes), "stem");
  assert.equal(describeAttribute("hasLeaf", attributes), "no leaf");
  assert.equal(describeAttribute("hasWorm", attributes), "worm unknown");
  assert.equal(describeAttribute("shineFactor", attributes), "extra shiny");
  assert.equal(describeAttribute("hasChemicals", attributes), "no chemicals");
});

test("wishes read as plain words; no wish gives null", () => {
  assert.equal(describeWish("size", { size: { min: 5, max: 10 } }), "size 5–10");
  assert.equal(describeWish("size", { size: { min: 5 } }), "size ≥ 5");
  assert.equal(
    describeWish("weight", { weight: { max: 247 } }),
    "weight ≤ 247 g",
  );
  assert.equal(describeWish("hasWorm", { hasWorm: false }), "no worm");
  assert.equal(describeWish("hasStem", { hasStem: true }), "stem");
  assert.equal(
    describeWish("shineFactor", { shineFactor: ["neutral", "extraShiny"] }),
    "neutral or extra shiny",
  );
  assert.equal(describeWish("shineFactor", { shineFactor: "dull" }), "dull");
  assert.equal(describeWish("hasLeaf", {}), null);
  assert.equal(describeWish("size", {}), null);
});
