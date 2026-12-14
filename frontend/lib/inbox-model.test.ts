import { test } from "node:test";
import assert from "node:assert/strict";
import {
  INBOX_PAGE_SIZE,
  pageWindow,
  parsePage,
  type RawInboxEntry,
  toFruitInbox,
  toInboxEntry,
  toInboxSummary,
} from "./inbox-model.ts";

// -----------------------------------------------------------------------------
// fixtures
// -----------------------------------------------------------------------------

const orange = {
  id: "fruit:seed_orange_12",
  type: "orange" as const,
  source: "seed" as const,
  attributes: {
    size: 6.9,
    weight: 176,
    hasStem: false,
    hasLeaf: false,
    hasWorm: false,
    shineFactor: "shiny" as const,
    hasChemicals: false,
  },
  preferences: { hasStem: true },
  communication: { attributes: "about me", preferences: "my wishes" },
  createdAt: "2026-12-13T23:47:48Z",
};

/** A conversation in which an apple arrived and seed_orange_12 was its best match. */
const row = (over: Partial<RawInboxEntry> = {}): RawInboxEntry => ({
  id: "message:m1",
  content: "Good news",
  createdAt: "2026-12-14T03:22:07Z",
  conversationId: "conversation:conv_1",
  arrivalId: "fruit:apple_new",
  arrivalType: "apple",
  partnerId: "fruit:seed_orange_12",
  topScore: 1,
  matchCount: 5,
  llm: { used: true, model: "claude-opus-5-5", latencyMs: 5106 },
  partnerLlm: { used: true, model: "claude-opus-5-5", latencyMs: 3093 },
  ...over,
});

// -----------------------------------------------------------------------------
// paging
// -----------------------------------------------------------------------------

test("the page parameter accepts whole numbers and falls back to 1", () => {
  assert.equal(parsePage(undefined), 1);
  assert.equal(parsePage("1"), 1);
  assert.equal(parsePage("3"), 3);
  assert.equal(parsePage("0"), 1);
  assert.equal(parsePage("-2"), 1);
  assert.equal(parsePage("2.5"), 1);
  assert.equal(parsePage("abc"), 1);
  assert.equal(parsePage("1; DROP TABLE fruit"), 1);
  assert.equal(parsePage("99999999999999999999"), 1);
});

test("a page window never points past what is there", () => {
  assert.deepEqual(pageWindow(0, 1, 20), { page: 1, pageCount: 1, start: 0 });
  assert.deepEqual(pageWindow(20, 1, 20), { page: 1, pageCount: 1, start: 0 });
  assert.deepEqual(pageWindow(21, 2, 20), { page: 2, pageCount: 2, start: 20 });
  assert.deepEqual(pageWindow(45, 3, 20), { page: 3, pageCount: 3, start: 40 });
  // Asked for more than exists: the last page, not an empty one.
  assert.deepEqual(pageWindow(45, 9, 20), { page: 3, pageCount: 3, start: 40 });
  assert.deepEqual(pageWindow(45, 0, 20), { page: 1, pageCount: 3, start: 0 });
  assert.deepEqual(pageWindow(45, Number.NaN, 20), {
    page: 1,
    pageCount: 3,
    start: 0,
  });
});

// -----------------------------------------------------------------------------
// entries
// -----------------------------------------------------------------------------

test("as the best match of a newcomer: the other fruit is the newcomer", () => {
  const entry = toInboxEntry("fruit:seed_orange_12", row());
  assert.equal(entry.reason, "partner");
  assert.deepEqual(entry.counterpart, { id: "fruit:apple_new", type: "apple" });
  // Its message was the partner message, so that usage applies.
  assert.equal(entry.llm.latencyMs, 3093);
  assert.equal(entry.topScore, 1);
  assert.equal(entry.conversationId, "conversation:conv_1");
});

test("about its own arrival: the other fruit is the partner that was told", () => {
  const entry = toInboxEntry("fruit:apple_new", row());
  assert.equal(entry.reason, "arrival");
  assert.deepEqual(entry.counterpart, {
    id: "fruit:seed_orange_12",
    type: "orange",
  });
  assert.equal(entry.llm.latencyMs, 5106);
  assert.equal(entry.matchCount, 5);
});

test("an arrival from before both parties were told has no counterpart", () => {
  // The database omits partner, partnerLlm and, without a match, topScore.
  const entry = toInboxEntry("fruit:apple_new", {
    id: "message:m0",
    content: "We compared you with 0 oranges.",
    createdAt: "2026-12-13T22:00:00Z",
    conversationId: "conversation:conv_0",
    arrivalId: "fruit:apple_new",
    arrivalType: "apple",
    matchCount: 0,
    llm: { used: false, fallbackReason: "missing_api_key" },
  });
  assert.equal(entry.reason, "arrival");
  assert.equal(entry.counterpart, null);
  assert.equal(entry.topScore, null);
  assert.deepEqual(entry.llm, {
    used: false,
    model: null,
    latencyMs: null,
    inputTokens: null,
    outputTokens: null,
    fallbackReason: "missing_api_key",
  });
});

test("an entry carries the answers of its match, seen from this fruit", () => {
  const edges = [{
    in: "fruit:apple_new",
    out: "fruit:seed_orange_12",
    toldAt: "2026-12-14T03:22:07Z",
    appleDecision: "accepted" as const,
  }];
  const asPartner = toInboxEntry("fruit:seed_orange_12", row(), edges);
  assert.deepEqual(asPartner.pair, {
    status: "open",
    mine: null,
    theirs: "accepted",
    closedAt: null,
    withdrawnBy: null,
  });
  const asArrival = toInboxEntry("fruit:apple_new", row(), edges);
  assert.equal(asArrival.pair?.mine, "accepted");
  assert.equal(asArrival.pair?.theirs, null);
});

test("no told edge, or nobody else told: nothing to answer", () => {
  // The edge of another pair does not count.
  const unrelated = [{
    in: "fruit:apple_other",
    out: "fruit:seed_orange_12",
    toldAt: "2026-12-14T03:22:07Z",
  }];
  assert.equal(toInboxEntry("fruit:seed_orange_12", row(), unrelated).pair, null);
  assert.equal(toInboxEntry("fruit:seed_orange_12", row()).pair, null);
  // An arrival nobody else was told about has no counterpart at all.
  const alone = toInboxEntry(
    "fruit:apple_new",
    row({ partnerId: undefined }),
    [{ in: "fruit:apple_new", out: "fruit:seed_orange_12", toldAt: "x" }],
  );
  assert.equal(alone.counterpart, null);
  assert.equal(alone.pair, null);
});

test("a partner message without recorded usage is not shown as model-written", () => {
  const entry = toInboxEntry(
    "fruit:seed_orange_12",
    row({ partnerLlm: undefined }),
  );
  assert.equal(entry.llm.used, false);
  assert.equal(entry.llm.model, null);
});

// -----------------------------------------------------------------------------
// the whole inbox
// -----------------------------------------------------------------------------

test("an inbox splits its messages by reason and carries the page", () => {
  const inbox = toFruitInbox({
    fruit: orange,
    counts: { total: 45, asArrival: 0 },
    pairs: { pairs: 60, asCandidate: 60, asBestOfNewcomer: 47, bestScore: 1 },
    window: pageWindow(45, 2, INBOX_PAGE_SIZE),
    entries: [row(), row({ id: "message:m2" })],
  });
  assert.equal(inbox.fruit.id, "fruit:seed_orange_12");
  assert.equal(inbox.fruit.createdAt, "2026-12-13T23:47:48Z");
  assert.equal(inbox.total, 45);
  assert.equal(inbox.asArrival, 0);
  assert.equal(inbox.asPartner, 45);
  assert.deepEqual(inbox.pairs, {
    total: 60,
    asCandidate: 60,
    asBestOfNewcomer: 47,
    bestScore: 1,
  });
  assert.equal(inbox.page, 2);
  assert.equal(inbox.pageCount, 3);
  assert.equal(inbox.pageSize, 20);
  // Nothing was said about a pear or open answers: in the pool, nothing to do.
  assert.equal(inbox.pairedWith, null);
  assert.equal(inbox.pairedAt, null);
  assert.equal(inbox.toAnswer, 0);
  assert.deepEqual(inbox.entries.map((entry) => entry.reason), [
    "partner",
    "partner",
  ]);
});

test("a fruit that is half of a pear names the other half, of the other kind", () => {
  const inbox = toFruitInbox({
    fruit: {
      ...orange,
      pairedWith: "fruit:apple_new",
      pairedAt: "2026-12-14T04:00:00Z",
    },
    counts: { total: 1, asArrival: 0 },
    pairs: {
      pairs: 3,
      asCandidate: 3,
      asBestOfNewcomer: 2,
      bestScore: 1,
      toAnswer: 0,
    },
    window: pageWindow(1, 1, INBOX_PAGE_SIZE),
    entries: [row()],
    edges: [{
      in: "fruit:apple_new",
      out: "fruit:seed_orange_12",
      toldAt: "2026-12-14T03:22:07Z",
      appleDecision: "accepted",
      orangeDecision: "accepted",
      status: "paired",
      closedAt: "2026-12-14T04:00:00Z",
      applePairedWith: "fruit:seed_orange_12",
      orangePairedWith: "fruit:apple_new",
    }],
  });
  assert.deepEqual(inbox.pairedWith, { id: "fruit:apple_new", type: "apple" });
  assert.equal(inbox.pairedAt, "2026-12-14T04:00:00Z");
  assert.equal(inbox.entries[0].pair?.status, "paired");
  assert.equal(inbox.entries[0].pair?.mine, "accepted");
});

test("open matches a fruit has not answered are counted for it", () => {
  const inbox = toFruitInbox({
    fruit: orange,
    counts: { total: 2, asArrival: 0 },
    pairs: {
      pairs: 4,
      asCandidate: 4,
      asBestOfNewcomer: 2,
      bestScore: 1,
      toAnswer: 2,
    },
    window: pageWindow(2, 1, INBOX_PAGE_SIZE),
    entries: [],
  });
  assert.equal(inbox.toAnswer, 2);
});

test("a fruit nobody wrote to and nobody was paired with gives zeros, not NaN", () => {
  const inbox = toFruitInbox({
    fruit: orange,
    counts: undefined,
    pairs: undefined,
    window: pageWindow(0, 1, INBOX_PAGE_SIZE),
    entries: [],
  });
  assert.equal(inbox.total, 0);
  assert.equal(inbox.asPartner, 0);
  assert.deepEqual(inbox.pairs, {
    total: 0,
    asCandidate: 0,
    asBestOfNewcomer: 0,
    bestScore: null,
  });
  assert.equal(inbox.pageCount, 1);
  assert.deepEqual(inbox.entries, []);
});

test("an empty maximum from the database is no best score", () => {
  // math::max over no rows does not give a usable number.
  for (const bestScore of [null, undefined, Number.NEGATIVE_INFINITY, Number.NaN]) {
    const inbox = toFruitInbox({
      fruit: orange,
      counts: { total: 0, asArrival: 0 },
      pairs: { pairs: 0, asCandidate: 0, asBestOfNewcomer: 0, bestScore },
      window: pageWindow(0, 1, INBOX_PAGE_SIZE),
      entries: [],
    });
    assert.equal(inbox.pairs.bestScore, null);
  }
});

test("an inbox summary row keeps the fruit, its kind and the count", () => {
  assert.deepEqual(
    toInboxSummary({
      fruitId: "fruit:seed_orange_12",
      type: "orange",
      messages: 7,
      latestAt: "2026-12-14T03:22:07Z",
    }),
    {
      fruitId: "fruit:seed_orange_12",
      fruitType: "orange",
      messages: 7,
      latestAt: "2026-12-14T03:22:07Z",
    },
  );
});
