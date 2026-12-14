import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addToFeed,
  ARRIVING_TIMEOUT_MS,
  classifyChange,
  CONNECTION_TEXT,
  describeLiveEvent,
  encodeSse,
  FEED_LIMIT,
  type FeedEvent,
  type FeedItem,
  feedKey,
  formatAgo,
  fruitTypeOf,
  LIVE_FIELDS,
  LIVE_TABLES,
  type LiveEvent,
  liveLineText,
  parseLiveMessage,
  pruneFeed,
  REFRESH_MAX_WAIT_MS,
  REFRESH_MIN_GAP_MS,
  REFRESH_QUIET_MS,
  refreshDelay,
  toWebSocketUrl,
} from "./live-model.ts";

const APPLE = "fruit:apple_0123456789abcdef0123456789abcdef";
const APPLE_2 = "fruit:apple_fedcba9876543210fedcba9876543210";
const ORANGE = "fruit:seed_orange_07";
const CONVERSATION = "conversation:conv_00112233445566778899aabbccddeeff";
const AT = "2026-12-14T09:00:00.000Z";
const TOLD = "2026-12-14T08:59:00Z";

const edge = (over: Record<string, unknown> = {}) => ({
  id: "matched_with:⟨5hco6cwhaaf6eob2v60w⟩",
  in: APPLE,
  out: ORANGE,
  mutualScore: 0.87,
  toldAt: TOLD,
  ...over,
});

// -----------------------------------------------------------------------------
// what is watched
// -----------------------------------------------------------------------------

test("every watched table has its fields, and no long ones", () => {
  for (const table of LIVE_TABLES) {
    assert.ok(LIVE_FIELDS[table].includes("id"), table);
  }
  const all = LIVE_TABLES.flatMap((table) => LIVE_FIELDS[table]);
  for (const long of ["breakdown", "communication", "attributes", "preferences"]) {
    assert.ok(!all.includes(long), long);
  }
});

test("a fruit's type is read from its id; anything else is not a fruit", () => {
  assert.equal(fruitTypeOf(APPLE), "apple");
  assert.equal(fruitTypeOf(ORANGE), "orange");
  assert.equal(fruitTypeOf("fruit:seed_apple_01"), "apple");
  assert.equal(fruitTypeOf("fruit:orange_0123456789abcdef0123456789abcdef"), "orange");
  for (const bad of [null, undefined, 7, "", "apple_01", "fruit:pear_01", "fruit:apple_xyz", "message:apple_0123456789abcdef0123456789abcdef"]) {
    assert.equal(fruitTypeOf(bad), null, String(bad));
  }
});

// -----------------------------------------------------------------------------
// classifying a change
// -----------------------------------------------------------------------------

test("a generated fruit being stored is an arrival in progress", () => {
  assert.deepEqual(
    classifyChange("fruit", "CREATE", { id: APPLE, source: "generated" }, AT),
    { kind: "arriving", at: AT, fruitId: APPLE, fruitType: "apple" },
  );
});

test("seed fruits, and fruits that change later, are not arrivals", () => {
  assert.equal(classifyChange("fruit", "CREATE", { id: ORANGE, source: "seed" }, AT), null);
  // A pear writes pairedWith on both fruits; the edge tells that story.
  assert.equal(classifyChange("fruit", "UPDATE", { id: APPLE, source: "generated" }, AT), null);
  assert.equal(classifyChange("fruit", "DELETE", { id: APPLE, source: "generated" }, AT), null);
  assert.equal(classifyChange("fruit", "CREATE", { id: "fruit:nope", source: "generated" }, AT), null);
});

test("a stored conversation is the result of an arrival", () => {
  assert.deepEqual(
    classifyChange("conversation", "CREATE", {
      id: CONVERSATION,
      fruit: APPLE,
      partner: ORANGE,
      topScore: 0.87,
      matchCount: 5,
    }, AT),
    {
      kind: "arrival",
      at: AT,
      conversationId: CONVERSATION,
      fruitId: APPLE,
      fruitType: "apple",
      partnerId: ORANGE,
      topScore: 0.87,
      matchCount: 5,
    },
  );
});

test("an arrival nobody else was told about has no partner; absent numbers are not invented", () => {
  const event = classifyChange("conversation", "CREATE", {
    id: CONVERSATION,
    fruit: ORANGE,
  }, AT);
  assert.deepEqual(event, {
    kind: "arrival",
    at: AT,
    conversationId: CONVERSATION,
    fruitId: ORANGE,
    fruitType: "orange",
    partnerId: null,
    topScore: null,
    matchCount: 0,
  });
});

test("a conversation with an id or a fruit of the wrong shape is ignored", () => {
  assert.equal(classifyChange("conversation", "CREATE", { id: "conversation:x", fruit: APPLE }, AT), null);
  assert.equal(classifyChange("conversation", "CREATE", { id: CONVERSATION, fruit: "fruit:x" }, AT), null);
  assert.equal(classifyChange("conversation", "UPDATE", { id: CONVERSATION, fruit: APPLE }, AT), null);
});

test("the proposals written during an arrival say nothing by themselves", () => {
  // Created: not told yet.
  assert.equal(classifyChange("matched_with", "CREATE", edge({ toldAt: undefined }), AT), null);
  // A proposal only the arriving fruit saw is withdrawn when it becomes a pear.
  assert.equal(classifyChange("matched_with", "UPDATE", edge({ toldAt: undefined, status: "withdrawn" }), AT), null);
  // Marked as told: the conversation of the same commit is the news.
  assert.equal(classifyChange("matched_with", "UPDATE", edge(), AT), null);
});

test("a first yes names who said it", () => {
  assert.deepEqual(
    classifyChange("matched_with", "UPDATE", edge({ appleDecision: "accepted" }), AT),
    { kind: "answer", at: AT, appleId: APPLE, orangeId: ORANGE, by: "apple" },
  );
  assert.deepEqual(
    classifyChange("matched_with", "UPDATE", edge({ orangeDecision: "accepted" }), AT),
    { kind: "answer", at: AT, appleId: APPLE, orangeId: ORANGE, by: "orange" },
  );
});

test("two yeses are a pear", () => {
  assert.deepEqual(
    classifyChange("matched_with", "UPDATE", edge({
      appleDecision: "accepted",
      orangeDecision: "accepted",
      status: "paired",
    }), AT),
    { kind: "pear", at: AT, appleId: APPLE, orangeId: ORANGE, mutualScore: 0.87 },
  );
});

test("a no names who said it, also after the other had said yes", () => {
  assert.deepEqual(
    classifyChange("matched_with", "UPDATE", edge({ orangeDecision: "declined", status: "declined" }), AT),
    { kind: "declined", at: AT, appleId: APPLE, orangeId: ORANGE, by: "orange" },
  );
  assert.deepEqual(
    classifyChange("matched_with", "UPDATE", edge({
      orangeDecision: "accepted",
      appleDecision: "declined",
      status: "declined",
    }), AT),
    { kind: "declined", at: AT, appleId: APPLE, orangeId: ORANGE, by: "apple" },
  );
});

test("a told match that is withdrawn is reported", () => {
  assert.deepEqual(
    classifyChange("matched_with", "UPDATE", edge({ appleDecision: "accepted", status: "withdrawn" }), AT),
    { kind: "withdrawn", at: AT, appleId: APPLE, orangeId: ORANGE },
  );
});

test("an edge that does not point apple → orange, or makes no sense, is ignored", () => {
  assert.equal(classifyChange("matched_with", "UPDATE", edge({ in: ORANGE, out: APPLE, status: "paired" }), AT), null);
  assert.equal(classifyChange("matched_with", "UPDATE", edge({ out: "fruit:x", status: "paired" }), AT), null);
  assert.equal(classifyChange("matched_with", "UPDATE", edge({ status: "declined" }), AT), null);
  assert.equal(classifyChange("matched_with", "UPDATE", edge({ status: "something" }), AT), null);
  for (const notARecord of [null, undefined, "x", 3, []]) {
    assert.equal(classifyChange("matched_with", "UPDATE", notARecord, AT), null);
  }
});

// -----------------------------------------------------------------------------
// the wire
// -----------------------------------------------------------------------------

const EVENTS: LiveEvent[] = [
  { kind: "arriving", at: AT, fruitId: APPLE, fruitType: "apple" },
  {
    kind: "arrival",
    at: AT,
    conversationId: CONVERSATION,
    fruitId: APPLE,
    fruitType: "apple",
    partnerId: ORANGE,
    topScore: 0.87,
    matchCount: 5,
  },
  {
    kind: "arrival",
    at: AT,
    conversationId: CONVERSATION,
    fruitId: ORANGE,
    fruitType: "orange",
    partnerId: null,
    topScore: null,
    matchCount: 0,
  },
  { kind: "answer", at: AT, appleId: APPLE, orangeId: ORANGE, by: "orange" },
  { kind: "pear", at: AT, appleId: APPLE, orangeId: ORANGE, mutualScore: 0.87 },
  { kind: "declined", at: AT, appleId: APPLE, orangeId: ORANGE, by: "apple" },
  { kind: "withdrawn", at: AT, appleId: APPLE, orangeId: ORANGE },
];

/** What EventSource hands to a listener for one encoded message. */
function decode(wire: string): { type: string; data: string } {
  assert.ok(wire.endsWith("\n\n"), "a blank line ends the event");
  const lines = wire.trimEnd().split("\n");
  assert.equal(lines.length, 2, "one event line, one data line");
  assert.ok(lines[0].startsWith("event: ") && lines[1].startsWith("data: "));
  return { type: lines[0].slice(7), data: lines[1].slice(6) };
}

test("every kind of event survives the trip to the browser unchanged", () => {
  for (const event of EVENTS) {
    const { type, data } = decode(encodeSse({ type: "change", event }));
    assert.equal(type, "change");
    assert.deepEqual(parseLiveMessage(type, data), { type: "change", event }, event.kind);
  }
});

test("status and ping survive the trip too", () => {
  for (const status of ["connecting", "live", "down"] as const) {
    const { type, data } = decode(encodeSse({ type: "status", status }));
    assert.deepEqual(parseLiveMessage(type, data), { type: "status", status });
  }
  const { type, data } = decode(encodeSse({ type: "ping" }));
  assert.deepEqual(parseLiveMessage(type, data), { type: "ping" });
});

test("the browser ignores what it does not understand", () => {
  const json = (value: unknown) => JSON.stringify(value);
  assert.equal(parseLiveMessage("change", "not json"), null);
  assert.equal(parseLiveMessage("status", json({ status: "great" })), null);
  assert.equal(parseLiveMessage("status", json(null)), null);
  assert.equal(parseLiveMessage("something", json({})), null);
  assert.equal(parseLiveMessage("change", json({ kind: "party", at: AT })), null);
  // Right kind, wrong content: a fruit id that is not one, a missing time.
  assert.equal(parseLiveMessage("change", json({ kind: "arriving", at: AT, fruitId: "fruit:x", fruitType: "apple" })), null);
  assert.equal(parseLiveMessage("change", json({ kind: "arriving", at: AT, fruitId: APPLE, fruitType: "orange" })), null);
  assert.equal(parseLiveMessage("change", json({ kind: "pear", appleId: APPLE, orangeId: ORANGE, mutualScore: 1 })), null);
  assert.equal(parseLiveMessage("change", json({ kind: "pear", at: AT, appleId: ORANGE, orangeId: APPLE, mutualScore: 1 })), null);
  assert.equal(parseLiveMessage("change", json({ ...EVENTS[1], conversationId: "javascript:alert(1)" })), null);
});

test("the live connection uses the WebSocket form of the configured address", () => {
  assert.equal(toWebSocketUrl("http://127.0.0.1:8000"), "ws://127.0.0.1:8000");
  assert.equal(toWebSocketUrl("https://db.example.com"), "wss://db.example.com");
  assert.equal(toWebSocketUrl("HTTP://localhost:8000/"), "ws://localhost:8000/");
  assert.equal(toWebSocketUrl("ws://127.0.0.1:8000"), "ws://127.0.0.1:8000");
  assert.equal(toWebSocketUrl("wss://db.example.com"), "wss://db.example.com");
});

// -----------------------------------------------------------------------------
// the feed
// -----------------------------------------------------------------------------

const kinds = (feed: readonly FeedItem[]) => feed.map((item) => item.event.kind);

/** The events that get a line: everything but a withdrawn match. */
const LINES = EVENTS.filter((event): event is FeedEvent => event.kind !== "withdrawn");

test("the newest event is first", () => {
  let feed = addToFeed([], EVENTS[0]);
  feed = addToFeed(feed, EVENTS[3]);
  assert.deepEqual(kinds(feed), ["answer", "arriving"]);
});

test("the result of an arrival takes the place of its arriving line", () => {
  let feed = addToFeed([], EVENTS[0]);
  feed = addToFeed(feed, EVENTS[3]);
  feed = addToFeed(feed, EVENTS[1]);
  assert.deepEqual(kinds(feed), ["arrival", "answer"]);
});

test("an arriving line that comes late does not hide the result", () => {
  const feed = addToFeed(addToFeed([], EVENTS[1]), EVENTS[0]);
  assert.deepEqual(kinds(feed), ["arrival"]);
});

test("two arrivals at once are two lines", () => {
  const other: LiveEvent = { kind: "arriving", at: AT, fruitId: APPLE_2, fruitType: "apple" };
  assert.equal(addToFeed(addToFeed([], EVENTS[0]), other).length, 2);
});

test("a withdrawn match adds no line: a pear withdraws many, and they would bury it", () => {
  let feed = addToFeed([], EVENTS[4]);
  for (let i = 0; i < 20; i++) {
    feed = addToFeed(feed, { kind: "withdrawn", at: AT, appleId: APPLE, orangeId: `fruit:seed_orange_${10 + i}` });
  }
  assert.deepEqual(kinds(feed), ["pear"]);
});

test("the same event twice is one line; a yes from each side would be two", () => {
  const yes: FeedEvent = { kind: "answer", at: AT, appleId: APPLE, orangeId: ORANGE, by: "apple" };
  assert.equal(addToFeed(addToFeed([], yes), { ...yes }).length, 1);
  assert.notEqual(feedKey(yes), feedKey({ ...yes, by: "orange" }));
  assert.notEqual(feedKey(yes), feedKey({ ...yes, appleId: APPLE_2 }));
});

test("the feed keeps the latest few and does not change the list it was given", () => {
  let feed: FeedItem[] = [];
  for (let i = 0; i < FEED_LIMIT + 5; i++) {
    const before = feed;
    const copy = [...feed];
    feed = addToFeed(feed, {
      kind: "pear",
      at: AT,
      appleId: `fruit:seed_apple_${String(i).padStart(2, "0")}`,
      orangeId: ORANGE,
      mutualScore: null,
    });
    assert.deepEqual(before, copy);
  }
  assert.equal(feed.length, FEED_LIMIT);
  assert.equal((feed[0].event as { appleId: string }).appleId, `fruit:seed_apple_${FEED_LIMIT + 4}`);
});

test("an arrival whose result never came is dropped after a while; nothing else is", () => {
  const start = Date.parse(AT);
  const feed = addToFeed(addToFeed([], EVENTS[4]), EVENTS[0]);
  assert.equal(pruneFeed(feed, start + ARRIVING_TIMEOUT_MS), feed, "unchanged, same list");
  assert.deepEqual(kinds(pruneFeed(feed, start + ARRIVING_TIMEOUT_MS + 1)), ["pear"]);
  assert.deepEqual(kinds(pruneFeed(feed, start + 10 * ARRIVING_TIMEOUT_MS)), ["pear"]);
});

// -----------------------------------------------------------------------------
// words
// -----------------------------------------------------------------------------

const say = (event: LiveEvent) => liveLineText(describeLiveEvent(event as FeedEvent));

test("each event reads as a sentence, with the names used on screen", () => {
  assert.equal(say(EVENTS[0]), "A new apple, apple_01234567, is arriving: it is stored and being matched.");
  assert.equal(say(EVENTS[1]), "apple_01234567 arrived. Best match: seed_orange_07 at 87%; both were told.");
  assert.equal(say(EVENTS[2]), "seed_orange_07 arrived. There is no apple in the pool to propose.");
  assert.equal(say(EVENTS[3]), "seed_orange_07 said yes to apple_01234567. One more yes makes a pear.");
  assert.equal(say(EVENTS[4]), "apple_01234567 and seed_orange_07 are a pear (87%): both said yes and left the pool. Their other open matches are withdrawn.");
  assert.equal(say(EVENTS[5]), "apple_01234567 said no to seed_orange_07. That match is closed.");
});

test("a pear without a stored score still reads as a sentence", () => {
  assert.equal(
    say({ ...EVENTS[4], mutualScore: null } as LiveEvent),
    "apple_01234567 and seed_orange_07 are a pear: both said yes and left the pool. Their other open matches are withdrawn.",
  );
});

test("an arrival whose best match was not told says so", () => {
  assert.equal(
    say({ ...EVENTS[1], partnerId: null, topScore: 0, matchCount: 5 } as LiveEvent),
    "apple_01234567 arrived. Its best match scores 0%; no orange was told.",
  );
});

test("a fruit in a line carries its type, so it can be drawn and linked", () => {
  const line = describeLiveEvent(LINES[3]);
  assert.deepEqual(
    line.parts.filter((part) => typeof part !== "string"),
    [{ fruitId: ORANGE, fruitType: "orange" }, { fruitId: APPLE, fruitType: "apple" }],
  );
});

test("only an arrival links to a conversation", () => {
  assert.deepEqual(describeLiveEvent(LINES[1]).link, {
    href: `/dashboard?conversation=${encodeURIComponent(CONVERSATION)}`,
    label: "Open the conversation",
  });
  for (const event of [LINES[0], LINES[3], LINES[4], LINES[5]]) {
    assert.equal(describeLiveEvent(event).link, null, event.kind);
  }
});

test("every connection state has a label and an explanation", () => {
  for (const state of ["connecting", "live", "reconnecting", "down", "unsupported"] as const) {
    assert.ok(CONNECTION_TEXT[state].label.length > 0);
    assert.ok(CONNECTION_TEXT[state].hint.length > 20);
  }
});

test("how long ago", () => {
  assert.equal(formatAgo(-50), "just now");
  assert.equal(formatAgo(4_999), "just now");
  assert.equal(formatAgo(5_000), "5 s ago");
  assert.equal(formatAgo(59_999), "59 s ago");
  assert.equal(formatAgo(60_000), "1 min ago");
  assert.equal(formatAgo(59 * 60_000), "59 min ago");
  assert.equal(formatAgo(2 * 3_600_000 + 5), "2 h ago");
});

// -----------------------------------------------------------------------------
// when to read the page again
// -----------------------------------------------------------------------------

test("a single event is on screen after the quiet time", () => {
  assert.equal(refreshDelay(10_000, 10_000, 0), REFRESH_QUIET_MS);
});

test("each event of a burst pushes the read back, but not past the longest wait", () => {
  const first = 10_000;
  assert.equal(refreshDelay(first + 100, first, 0), REFRESH_QUIET_MS);
  assert.equal(refreshDelay(first + 1_900, first, 0), 100);
  assert.equal(refreshDelay(first + REFRESH_MAX_WAIT_MS, first, 0), 0);
  assert.equal(refreshDelay(first + 9_999, first, 0), 0, "never negative");
});

test("the page is not read again right after it was read", () => {
  // Read 200 ms ago: the next read waits for the gap, not just the quiet time.
  assert.equal(refreshDelay(10_000, 10_000, 9_800), REFRESH_MIN_GAP_MS - 200);
  // Read long ago: only the quiet time counts.
  assert.equal(refreshDelay(10_000, 10_000, 1_000), REFRESH_QUIET_MS);
});

test("under a steady stream of events the page is read about once a second", () => {
  // One event every 50 ms for 10 s; the caller replaces its timer every time.
  let lastRefresh = 0;
  let firstPending: number | null = null;
  let due: number | null = null;
  const reads: number[] = [];
  for (let now = 100_000; now < 110_000; now += 10) {
    if (due !== null && now >= due) {
      reads.push(now);
      lastRefresh = now;
      firstPending = null;
      due = null;
    }
    if (now % 50 === 0) {
      firstPending ??= now;
      due = now + refreshDelay(now, firstPending, lastRefresh);
    }
  }
  assert.ok(reads.length >= 4 && reads.length <= 10, `${reads.length} reads`);
  for (let i = 1; i < reads.length; i++) {
    assert.ok(reads[i] - reads[i - 1] >= REFRESH_MIN_GAP_MS, "never closer than the gap");
    assert.ok(reads[i] - reads[i - 1] <= REFRESH_MAX_WAIT_MS + REFRESH_MIN_GAP_MS, "never starved");
  }
});
