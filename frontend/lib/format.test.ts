import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countOf,
  decisionWord,
  describeAttribute,
  describeAuthor,
  describeWish,
  formatCompact,
  formatDuration,
  formatPercent,
  fruitHref,
  fruitKey,
  isFruitKey,
  percent,
  shortFruitId,
  STATUS_ICONS,
  STATUS_LABELS,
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

test("a fruit's page is addressed by the key of its record id", () => {
  assert.equal(fruitKey("fruit:seed_orange_07"), "seed_orange_07");
  assert.equal(fruitKey("seed_orange_07"), "seed_orange_07");
  assert.equal(fruitHref("fruit:seed_orange_07"), "/dashboard/fruits/seed_orange_07");
  assert.equal(
    fruitHref("fruit:apple_86b16c4c194f4dfea788f1035c19940a"),
    "/dashboard/fruits/apple_86b16c4c194f4dfea788f1035c19940a",
  );
});

test("only the two real key shapes are accepted from a URL", () => {
  assert.equal(isFruitKey("seed_apple_01"), true);
  assert.equal(isFruitKey("seed_orange_20"), true);
  assert.equal(isFruitKey("apple_86b16c4c194f4dfea788f1035c19940a"), true);
  assert.equal(isFruitKey("orange_dac50b23a22840d3a30ccdd99fb7698b"), true);

  for (
    const bad of [
      "",
      "seed_orange_7",
      "seed_pear_01",
      "apple_86b16c4c", // the short display name is not a key
      "apple_86B16C4C194F4DFEA788F1035C19940A",
      "apple_86b16c4c194f4dfea788f1035c19940a0",
      "fruit:seed_orange_07",
      "conv_86b16c4c194f4dfea788f1035c19940a",
      "seed_orange_07; DROP TABLE fruit",
      "seed_orange_07\n",
      "../dashboard",
    ]
  ) {
    assert.equal(isFruitKey(bad), false, JSON.stringify(bad));
  }
  assert.equal(isFruitKey(undefined), false);
  assert.equal(isFruitKey(7), false);
});

test("a message says who wrote it: the model, or the template and why", () => {
  assert.equal(
    describeAuthor({
      used: true,
      model: "claude-opus-5-5",
      latencyMs: 3093,
      fallbackReason: null,
    }),
    "written by claude-opus-5-5 in 3.1 s",
  );
  assert.equal(
    describeAuthor({ used: true, model: null, latencyMs: null, fallbackReason: null }),
    "written by the model in —",
  );
  assert.equal(
    describeAuthor({
      used: false,
      model: null,
      latencyMs: null,
      fallbackReason: "missing_api_key",
    }),
    "built-in template (missing_api_key)",
  );
  assert.equal(
    describeAuthor({ used: false, model: null, latencyMs: null, fallbackReason: null }),
    "built-in template",
  );
});

test("counts are spelled with the right number", () => {
  assert.equal(countOf(0, "message"), "0 messages");
  assert.equal(countOf(1, "message"), "1 message");
  assert.equal(countOf(45, "message"), "45 messages");
  assert.equal(countOf(1200, "pair"), "1,200 pairs");
  assert.equal(countOf(1, "match", "matches"), "1 match");
  assert.equal(countOf(2, "match", "matches"), "2 matches");
});

test("answers and outcomes have words, and every status has an icon and a label", () => {
  assert.equal(decisionWord("accepted"), "yes");
  assert.equal(decisionWord("declined"), "no");
  assert.equal(decisionWord(null), "not yet");
  for (const status of ["open", "paired", "declined", "withdrawn"] as const) {
    assert.ok(STATUS_LABELS[status].length > 0, status);
    assert.ok(STATUS_ICONS[status].length > 0, status);
  }
  assert.equal(new Set(Object.values(STATUS_ICONS)).size, 4);
});
