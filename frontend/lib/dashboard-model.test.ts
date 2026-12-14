import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildHistogram,
  buildMetrics,
  buildWishOutcomes,
  type RawConversation,
  type RawEdge,
  type RawMessage,
  type RawMetrics,
  toConversationDetail,
  toConversationSummary,
} from "./dashboard-model.ts";
import type { FruitType } from "./types.ts";

// -----------------------------------------------------------------------------
// fixtures
// -----------------------------------------------------------------------------

const attributes = {
  size: 7,
  weight: 180,
  hasStem: true,
  hasLeaf: false,
  hasWorm: false,
  shineFactor: "shiny" as const,
  hasChemicals: null,
};

const fruit = (id: string, type: FruitType) => ({
  id,
  type,
  source: "generated" as const,
  attributes,
  preferences: { hasWorm: false },
  communication: { attributes: "about me", preferences: "my wishes" },
});

const emptyRaw: RawMetrics = {
  pool: [],
  conversations: undefined,
  lift: undefined,
  llm: [],
  proposals: undefined,
  answers: undefined,
  partners: undefined,
  histogram: [],
  trend: [],
  outcomes: [],
  topPears: [],
  matchedFruits: 0,
};

// -----------------------------------------------------------------------------
// metrics
// -----------------------------------------------------------------------------

test("an empty database yields zeros and nulls, never NaN", () => {
  const metrics = buildMetrics(emptyRaw);
  assert.equal(metrics.conversations, 0);
  assert.equal(metrics.greatPearRate, null);
  assert.equal(metrics.meanBestScore, null);
  assert.equal(metrics.lift, null);
  assert.equal(metrics.meanDirectionGap, null);
  assert.deepEqual(metrics.coverage, { matched: 0, total: 0 });
  assert.equal(metrics.bestScoreHistogram.length, 10);
  assert.deepEqual(metrics.trend, []);
  assert.deepEqual(metrics.partners, { told: 0, byModel: 0 });
  assert.equal(metrics.llm.inputTokens, 0);
  assert.deepEqual(metrics.pool.available, { apples: 0, oranges: 0, total: 0 });
  assert.deepEqual(metrics.answers, {
    told: 0,
    pears: 0,
    declined: 0,
    withdrawn: 0,
    open: 0,
    yes: 0,
    no: 0,
  });
});

test("pool is split by type and by source", () => {
  const { pool } = buildMetrics({
    ...emptyRaw,
    pool: [
      { type: "apple", source: "seed", total: 20 },
      { type: "apple", source: "generated", total: 11 },
      { type: "orange", source: "seed", total: 20 },
      { type: "orange", source: "generated", total: 11 },
    ],
  });
  assert.deepEqual(pool, {
    apples: 31,
    oranges: 31,
    seed: 40,
    generated: 22,
    total: 62,
    // No row says anything about pears: every fruit is still in the pool.
    available: { apples: 31, oranges: 31, total: 62 },
  });
});

test("fruits that are part of a pear have left the pool", () => {
  const { pool } = buildMetrics({
    ...emptyRaw,
    pool: [
      { type: "apple", source: "seed", total: 20, paired: 1 },
      { type: "apple", source: "generated", total: 17, paired: 2 },
      { type: "orange", source: "seed", total: 20, paired: 3 },
      { type: "orange", source: "generated", total: 18, paired: 0 },
    ],
  });
  // Three pears: three apples and three oranges are gone, everyone is counted.
  assert.equal(pool.total, 75);
  assert.deepEqual(pool.available, { apples: 34, oranges: 35, total: 69 });
});

test("answers are passed through, so the tiles can add them up", () => {
  const { answers } = buildMetrics({
    ...emptyRaw,
    answers: {
      told: 8,
      pears: 1,
      declined: 1,
      withdrawn: 2,
      open: 4,
      yes: 3,
      no: 1,
    },
  });
  assert.equal(
    answers.pears + answers.declined + answers.withdrawn + answers.open,
    answers.told,
  );
  assert.equal(answers.yes, 3);
});

test("great-pear rate is great / conversations", () => {
  const metrics = buildMetrics({
    ...emptyRaw,
    conversations: {
      conversations: 22,
      great: 21,
      unmatched: 0,
      meanBest: 0.9606,
      medianBest: 1,
      meanDurationMs: 3472.7,
    },
  });
  assert.equal(metrics.greatPears, 21);
  assert.equal(metrics.greatPearRate, 21 / 22);
  assert.equal(metrics.medianBestScore, 1);
});

test("lift is reported only over conversations that have a baseline", () => {
  const without = buildMetrics({
    ...emptyRaw,
    lift: { n: 0, meanBest: null, meanPool: null },
  });
  assert.equal(without.lift, null);

  const withBaseline = buildMetrics({
    ...emptyRaw,
    lift: { n: 3, meanBest: 0.95, meanPool: 0.31 },
  });
  assert.deepEqual(withBaseline.lift, {
    conversations: 3,
    meanBest: 0.95,
    meanPool: 0.31,
  });
});

test("llm usage separates narrated from template conversations", () => {
  const { llm } = buildMetrics({
    ...emptyRaw,
    llm: [
      {
        used: false,
        n: 5,
        meanLatencyMs: null,
        inputTokens: 0,
        outputTokens: 0,
      },
      {
        used: true,
        n: 17,
        meanLatencyMs: 4450.4,
        inputTokens: 59000,
        outputTokens: 6900,
      },
    ],
  });
  assert.deepEqual(llm, {
    narrated: 17,
    template: 5,
    meanLatencyMs: 4450.4,
    inputTokens: 59000,
    outputTokens: 6900,
  });
});

test("partners told are counted, and their tokens added to the total", () => {
  const metrics = buildMetrics({
    ...emptyRaw,
    llm: [
      {
        used: true,
        n: 17,
        meanLatencyMs: 4450.4,
        inputTokens: 59000,
        outputTokens: 6900,
      },
    ],
    partners: { told: 4, byModel: 3, inputTokens: 5788, outputTokens: 1256 },
  });
  assert.deepEqual(metrics.partners, { told: 4, byModel: 3 });
  assert.equal(metrics.llm.inputTokens, 64788);
  assert.equal(metrics.llm.outputTokens, 8156);
  // Latency and the narrated count stay about the arrivals only.
  assert.equal(metrics.llm.narrated, 17);
  assert.equal(metrics.llm.meanLatencyMs, 4450.4);
});

test("partner tokens are null when every partner got the template", () => {
  // math::sum over absent fields: SurrealDB returns 0, but null must be safe too.
  const metrics = buildMetrics({
    ...emptyRaw,
    partners: { told: 2, byModel: 0, inputTokens: null, outputTokens: null },
  });
  assert.deepEqual(metrics.partners, { told: 2, byModel: 0 });
  assert.equal(metrics.llm.inputTokens, 0);
  assert.equal(metrics.llm.outputTokens, 0);
});

test("trend is returned oldest first", () => {
  const { trend } = buildMetrics({
    ...emptyRaw,
    trend: [
      {
        id: "conversation:b",
        createdAt: "2026-12-14T00:02:00Z",
        type: "orange",
        topScore: 1,
        poolMeanScore: 0.23,
      },
      { id: "conversation:a", createdAt: "2026-12-14T00:01:00Z", type: "apple" },
    ],
  });
  assert.deepEqual(trend.map((point) => point.conversationId), [
    "conversation:a",
    "conversation:b",
  ]);
  assert.deepEqual(trend[0], {
    conversationId: "conversation:a",
    createdAt: "2026-12-14T00:01:00Z",
    fruitType: "apple",
    best: null,
    pool: null,
  });
  assert.equal(trend[1].pool, 0.23);
});

test("histogram always has ten buckets and folds 100% into the last", () => {
  // SurrealDB returns the bucket as 7.0, 8.0, 9 — numbers, sometimes floats.
  const buckets = buildHistogram([
    { bucket: 7.0, n: 1 },
    { bucket: 8.0, n: 3 },
    { bucket: 9, n: 17 },
    { bucket: 10, n: 2 },
  ]);
  assert.equal(buckets.length, 10);
  assert.deepEqual(buckets.map((bucket) => bucket.count), [
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    1,
    3,
    19,
  ]);
  assert.deepEqual(
    [buckets[0].fromPercent, buckets[0].toPercent, buckets[9].toPercent],
    [0, 10, 100],
  );
});

test("wish outcomes are pivoted per attribute in a fixed order", () => {
  const rows = buildWishOutcomes([
    { attribute: "hasWorm", outcome: "met", n: 97 },
    { attribute: "hasWorm", outcome: "unknown", n: 5 },
    { attribute: "hasWorm", outcome: "unmet", n: 2 },
    { attribute: "size", outcome: "partial", n: 4 },
    { attribute: "size", outcome: "met", n: 30 },
  ]);
  assert.deepEqual(rows, [
    { attribute: "size", met: 30, partial: 4, unknown: 0, unmet: 0, total: 34 },
    {
      attribute: "hasWorm",
      met: 97,
      partial: 0,
      unknown: 5,
      unmet: 2,
      total: 104,
    },
  ]);
});

// -----------------------------------------------------------------------------
// conversations
// -----------------------------------------------------------------------------

test("summary normalises missing scores to null", () => {
  const summary = toConversationSummary({
    id: "conversation:conv_1",
    createdAt: "2026-12-14T00:00:00Z",
    fruitId: "fruit:apple_1",
    type: "apple",
    matchCount: 0,
    llmUsed: false,
    durationMs: 12,
  });
  assert.equal(summary.topScore, null);
  assert.equal(summary.poolMeanScore, null);
  assert.equal(summary.fruitType, "apple");
});

const messages: RawMessage[] = [
  {
    seq: 2,
    role: "fruit",
    kind: "preferences",
    content: "b",
    createdAt: "2026-12-14T00:00:00Z",
  },
  {
    seq: 1,
    role: "fruit",
    kind: "attributes",
    content: "a",
    createdAt: "2026-12-14T00:00:00Z",
  },
];

const conversation = (type: FruitType): RawConversation => ({
  id: "conversation:conv_1",
  createdAt: "2026-12-14T00:00:00Z",
  candidatesConsidered: 31,
  matchCount: 2,
  topScore: 0.9,
  poolMeanScore: 0.23,
  algorithmVersion: "v1",
  durationMs: 4684,
  llm: { used: false, fallbackReason: "missing_api_key" },
  fruit: fruit(`fruit:${type}_new`, type),
});

const edge = (rank: number): RawEdge => ({
  rank,
  mutualScore: 0.9,
  appleToOrangeScore: 0.8,
  orangeToAppleScore: 1,
  breakdown: {
    apple: [{ attribute: "hasWorm", outcome: "met", satisfaction: 1, weight: 2 }],
    orange: [],
  },
  apple: fruit("fruit:apple_a", "apple"),
  orange: fruit("fruit:orange_o", "orange"),
});

test("for an apple, the partner is the orange and its own wishes are the apple's", () => {
  const detail = toConversationDetail(conversation("apple"), messages, [
    edge(2),
    edge(1),
  ]);
  assert.deepEqual(detail.matches.map((match) => match.rank), [1, 2]);
  const [first] = detail.matches;
  assert.equal(first.partner.id, "fruit:orange_o");
  assert.equal(first.fruitLikesPartner.score, 0.8);
  assert.equal(first.fruitLikesPartner.criteria.length, 1);
  assert.equal(first.partnerLikesFruit.score, 1);
  assert.equal(first.partnerLikesFruit.criteria.length, 0);
});

test("for an orange, the same edge is read from the other side", () => {
  const detail = toConversationDetail(conversation("orange"), messages, [
    edge(1),
  ]);
  const [first] = detail.matches;
  assert.equal(first.partner.id, "fruit:apple_a");
  assert.equal(first.fruitLikesPartner.score, 1);
  assert.equal(first.fruitLikesPartner.criteria.length, 0);
  assert.equal(first.partnerLikesFruit.score, 0.8);
  assert.equal(first.partnerLikesFruit.criteria.length, 1);
});

test("only the pair both fruits were told about carries answers", () => {
  const detail = toConversationDetail(conversation("apple"), messages, [
    { ...edge(1), toldAt: "2026-12-14T00:00:05Z", appleDecision: "accepted" },
    edge(2),
  ]);
  assert.deepEqual(detail.matches[0].answers, {
    status: "open",
    apple: "accepted",
    orange: null,
    toldAt: "2026-12-14T00:00:05Z",
    closedAt: null,
  });
  // Rank 2 was shown to the arriving fruit alone: there is nothing to answer.
  assert.equal(detail.matches[1].answers, null);
});

test("detail sorts messages and fills absent llm fields with null", () => {
  const detail = toConversationDetail(conversation("apple"), messages, []);
  assert.deepEqual(detail.messages.map((message) => message.seq), [1, 2]);
  assert.deepEqual(detail.llm, {
    used: false,
    model: null,
    latencyMs: null,
    inputTokens: null,
    outputTokens: null,
    fallbackReason: "missing_api_key",
  });
  assert.equal(detail.poolMeanScore, 0.23);
  assert.equal(detail.fruit.type, "apple");
  assert.deepEqual(detail.messages.map((message) => message.recipientId), [
    null,
    null,
  ]);
});

const result = (seq: number, content: string, recipient?: string): RawMessage => ({
  seq,
  role: "matchmaker",
  kind: "result",
  content,
  createdAt: "2026-12-14T00:00:00Z",
  ...(recipient ? { recipient } : {}),
});

test("both parties: each result goes to the fruit it is addressed to", () => {
  const detail = toConversationDetail(
    {
      ...conversation("apple"),
      partner: "fruit:orange_o",
      partnerLlm: { used: true, model: "claude-opus-5-5", latencyMs: 2100 },
    },
    // Stored order must not matter: the address decides, not the position.
    [
      result(6, "to the orange", "fruit:orange_o"),
      ...messages,
      result(5, "to the apple", "fruit:apple_new"),
    ],
    [edge(1)],
  );
  assert.equal(detail.resultMessage, "to the apple");
  assert.deepEqual(detail.partner, {
    fruitId: "fruit:orange_o",
    message: "to the orange",
    llm: {
      used: true,
      model: "claude-opus-5-5",
      latencyMs: 2100,
      inputTokens: null,
      outputTokens: null,
      fallbackReason: null,
    },
  });
  // The arriving fruit's own usage is untouched by the partner's.
  assert.equal(detail.llm.used, false);
});

test("a conversation from before both parties were told still shows its result", () => {
  const detail = toConversationDetail(
    conversation("apple"),
    [...messages, result(5, "the only result")],
    [edge(1)],
  );
  assert.equal(detail.resultMessage, "the only result");
  assert.equal(detail.partner, null);
});

test("nobody else told: no partner, and no result means null, not a crash", () => {
  const detail = toConversationDetail(conversation("apple"), messages, []);
  assert.equal(detail.resultMessage, null);
  assert.equal(detail.partner, null);
});

test("a partner without its message is not shown as told", () => {
  const detail = toConversationDetail(
    { ...conversation("apple"), partner: "fruit:orange_o" },
    [...messages, result(5, "to the apple", "fruit:apple_new")],
    [edge(1)],
  );
  assert.equal(detail.resultMessage, "to the apple");
  assert.equal(detail.partner, null);
});
