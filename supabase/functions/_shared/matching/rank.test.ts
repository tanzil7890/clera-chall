import { assertEquals } from "std/assert";
import type {
  Fruit,
  FruitAttributes,
  FruitPreferences,
  FruitType,
} from "../generateFruit.ts";
import type { StoredFruit } from "../domain.ts";
import { rankCandidates } from "./rank.ts";

const baseAttributes: FruitAttributes = {
  size: 7,
  weight: 180,
  hasStem: true,
  hasLeaf: false,
  hasWorm: false,
  shineFactor: "shiny",
  hasChemicals: false,
};

function stored(
  id: string,
  type: FruitType,
  attributes: Partial<FruitAttributes> = {},
  preferences: FruitPreferences = {},
): StoredFruit {
  return {
    id,
    type,
    attributes: { ...baseAttributes, ...attributes },
    preferences,
    source: "seed",
    communication: { attributes: "", preferences: "" },
    createdAt: "2026-01-01T00:00:00Z",
  };
}

const apple: Fruit = {
  type: "apple",
  attributes: baseAttributes,
  preferences: { hasWorm: false, shineFactor: ["shiny"] },
};

Deno.test("ranks best mutual score first and numbers ranks from 1", () => {
  const ranked = rankCandidates(apple, [
    stored("fruit:wormy", "orange", { hasWorm: true }),
    stored("fruit:perfect", "orange"),
    stored("fruit:dullish", "orange", { shineFactor: "neutral" }),
  ], { limit: 10 });
  assertEquals(ranked.map((match) => match.candidate.id), [
    "fruit:perfect",
    "fruit:dullish",
    "fruit:wormy",
  ]);
  assertEquals(ranked.map((match) => match.rank), [1, 2, 3]);
  assertEquals(ranked[0].mutualScore, 1);
});

Deno.test("the candidate's preferences count too", () => {
  const picky = stored("fruit:picky", "orange", {}, { hasStem: false }); // apple has a stem
  const easy = stored("fruit:easy", "orange");
  const ranked = rankCandidates(apple, [picky, easy], { limit: 10 });
  assertEquals(ranked[0].candidate.id, "fruit:easy");
  assertEquals(ranked[1].candidateLikesIncoming.score, 0);
  assertEquals(ranked[1].mutualScore, 0);
});

Deno.test("never matches a fruit with its own type", () => {
  const ranked = rankCandidates(apple, [
    stored("fruit:a2", "apple"),
    stored("fruit:o1", "orange"),
  ], {
    limit: 10,
  });
  assertEquals(ranked.map((match) => match.candidate.id), ["fruit:o1"]);
});

Deno.test("respects limit and minMutualScore", () => {
  const candidates = [
    stored("fruit:o1", "orange"),
    stored("fruit:o2", "orange"),
    stored("fruit:o3", "orange", { hasWorm: true, shineFactor: "dull" }),
  ];
  assertEquals(rankCandidates(apple, candidates, { limit: 2 }).length, 2);
  assertEquals(
    rankCandidates(apple, candidates, { limit: 10, minMutualScore: 0.5 })
      .length,
    2,
  );
});

Deno.test("on equal scores, the pairing backed by more checked wishes wins", () => {
  const noWishes = stored("fruit:a-no-wishes", "orange");
  const twoWishes = stored("fruit:z-two-wishes", "orange", {}, {
    hasStem: true,
    hasWorm: false,
  });
  const ranked = rankCandidates(apple, [noWishes, twoWishes], { limit: 10 });
  assertEquals(ranked.map((match) => match.mutualScore), [1, 1]);
  assertEquals(ranked[0].candidate.id, "fruit:z-two-wishes");
});

Deno.test("remaining ties break deterministically by candidate id", () => {
  const ranked = rankCandidates(apple, [
    stored("fruit:b", "orange"),
    stored("fruit:a", "orange"),
  ], {
    limit: 10,
  });
  assertEquals(ranked.map((match) => match.candidate.id), [
    "fruit:a",
    "fruit:b",
  ]);
});

Deno.test("an empty pool yields no matches", () => {
  assertEquals(rankCandidates(apple, [], { limit: 5 }), []);
});
