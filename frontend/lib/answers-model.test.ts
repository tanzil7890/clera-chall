import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildAnswerSummary,
  findToldEdge,
  parseAnswerBody,
  type RawToldEdge,
  toPairAnswers,
  toPairView,
  toToldPair,
} from "./answers-model.ts";

const APPLE = "fruit:apple_0123456789abcdef0123456789abcdef";
const ORANGE = "fruit:seed_orange_07";
const told = "2026-12-14T03:22:07Z";

const edge = (over: Partial<RawToldEdge> = {}): RawToldEdge => ({
  in: APPLE,
  out: ORANGE,
  toldAt: told,
  ...over,
});

// -----------------------------------------------------------------------------
// answers
// -----------------------------------------------------------------------------

test("a proposal only the arriving fruit was shown has nothing to answer", () => {
  assert.equal(toPairAnswers({}), null);
  assert.equal(toPairAnswers({ toldAt: null, appleDecision: "accepted" }), null);
  assert.equal(toPairView(APPLE, { in: APPLE, out: ORANGE }), null);
});

test("a told pair without answers is open, with explicit nulls", () => {
  assert.deepEqual(toPairAnswers({ toldAt: told }), {
    status: "open",
    apple: null,
    orange: null,
    toldAt: told,
    closedAt: null,
  });
});

test("answers and the outcome are read from the edge", () => {
  assert.deepEqual(
    toPairAnswers({
      toldAt: told,
      appleDecision: "accepted",
      orangeDecision: "accepted",
      status: "paired",
      closedAt: "2026-12-14T04:00:00Z",
    }),
    {
      status: "paired",
      apple: "accepted",
      orange: "accepted",
      toldAt: told,
      closedAt: "2026-12-14T04:00:00Z",
    },
  );
});

test("the same pair is turned to face either of its fruits", () => {
  const waiting = edge({ appleDecision: "accepted" });
  const asApple = toPairView(APPLE, waiting);
  const asOrange = toPairView(ORANGE, waiting);
  assert.equal(asApple?.mine, "accepted");
  assert.equal(asApple?.theirs, null);
  assert.equal(asOrange?.mine, null);
  assert.equal(asOrange?.theirs, "accepted");
  assert.equal(asApple?.status, "open");
  assert.equal(asApple?.withdrawnBy, null);
});

test("a withdrawn pair says which of the two became a pear elsewhere", () => {
  const other = "fruit:apple_ffffffffffffffffffffffffffffffff";
  // The orange became a pear with another apple.
  const orangeLeft = edge({
    status: "withdrawn",
    closedAt: "2026-12-14T04:00:00Z",
    orangePairedWith: other,
  });
  assert.deepEqual(toPairView(APPLE, orangeLeft)?.withdrawnBy, {
    who: "other",
    pairedWithId: other,
  });
  assert.deepEqual(toPairView(ORANGE, orangeLeft)?.withdrawnBy, {
    who: "this",
    pairedWithId: other,
  });
  // Nothing recorded about who left: the view says so by saying nothing.
  assert.equal(
    toPairView(APPLE, edge({ status: "withdrawn" }))?.withdrawnBy,
    null,
  );
});

test("a pear is not described as withdrawn by its own pairing", () => {
  const pear = edge({
    appleDecision: "accepted",
    orangeDecision: "accepted",
    status: "paired",
    applePairedWith: ORANGE,
    orangePairedWith: APPLE,
  });
  assert.equal(toPairView(APPLE, pear)?.status, "paired");
  assert.equal(toPairView(APPLE, pear)?.withdrawnBy, null);
});

test("the told edge of two fruits is found whichever of them is the apple", () => {
  const edges = [edge(), edge({ out: "fruit:seed_orange_08" })];
  assert.equal(findToldEdge(edges, APPLE, ORANGE), edges[0]);
  assert.equal(findToldEdge(edges, ORANGE, APPLE), edges[0]);
  assert.equal(findToldEdge(edges, APPLE, "fruit:seed_orange_09"), undefined);
});

test("a row of the answers table keeps the pair and its score", () => {
  assert.deepEqual(
    toToldPair({
      appleId: APPLE,
      orangeId: ORANGE,
      mutualScore: 0.91,
      toldAt: told,
      orangeDecision: "declined",
      status: "declined",
      closedAt: "2026-12-14T04:00:00Z",
    }),
    {
      appleId: APPLE,
      orangeId: ORANGE,
      mutualScore: 0.91,
      status: "declined",
      apple: null,
      orange: "declined",
      toldAt: told,
      closedAt: "2026-12-14T04:00:00Z",
    },
  );
  assert.equal(
    toToldPair({ appleId: APPLE, orangeId: ORANGE, mutualScore: 1 }),
    null,
  );
});

test("the summary is zeros when nothing was told, never NaN or undefined", () => {
  const empty = {
    told: 0,
    pears: 0,
    declined: 0,
    withdrawn: 0,
    open: 0,
    yes: 0,
    no: 0,
  };
  assert.deepEqual(buildAnswerSummary(undefined), empty);
  assert.deepEqual(buildAnswerSummary({}), empty);
  assert.deepEqual(
    buildAnswerSummary({
      told: 7,
      pears: 2,
      declined: 1,
      withdrawn: 4,
      open: 0,
      yes: 7,
      no: 1,
    }),
    { told: 7, pears: 2, declined: 1, withdrawn: 4, open: 0, yes: 7, no: 1 },
  );
});

// -----------------------------------------------------------------------------
// the request
// -----------------------------------------------------------------------------

test("a well-formed answer is accepted as it is", () => {
  assert.deepEqual(
    parseAnswerBody({ fruitId: APPLE, partnerId: ORANGE, decision: "accept" }),
    {
      ok: true,
      request: { fruitId: APPLE, partnerId: ORANGE, decision: "accept" },
    },
  );
  const declined = parseAnswerBody({
    fruitId: ORANGE,
    partnerId: APPLE,
    decision: "decline",
    extra: 1,
  });
  assert.equal(declined.ok && declined.request.decision, "decline");
  assert.equal(declined.ok && "extra" in declined.request, false);
});

test("anything else is refused before it is sent on", () => {
  const bad: unknown[] = [
    undefined,
    null,
    "accept",
    [APPLE, ORANGE, "accept"],
    {},
    { fruitId: APPLE, partnerId: ORANGE },
    { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
    { fruitId: APPLE, partnerId: ORANGE, decision: "maybe" },
    { fruitId: APPLE, partnerId: APPLE, decision: "accept" },
    // a key without its table, a short display name, another table
    { fruitId: "apple_0123456789abcdef0123456789abcdef", partnerId: ORANGE, decision: "accept" },
    { fruitId: "fruit:apple_01234567", partnerId: ORANGE, decision: "accept" },
    { fruitId: "conversation:conv_0123456789abcdef0123456789abcdef", partnerId: ORANGE, decision: "accept" },
    { fruitId: `${APPLE}; DELETE fruit`, partnerId: ORANGE, decision: "accept" },
    { fruitId: APPLE, partnerId: 7, decision: "accept" },
  ];
  for (const body of bad) {
    const parsed = parseAnswerBody(body);
    assert.equal(parsed.ok, false, JSON.stringify(body));
  }
});
