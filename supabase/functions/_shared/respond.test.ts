import { assertEquals, assertRejects } from "std/assert";
import type { FruitType } from "./generateFruit.ts";
import type { MatchResponseStore, MatchState, MatchWrite } from "./domain.ts";
import { parseRespondRequest, respondToMatch } from "./respond.ts";

const APPLE = "fruit:apple_0123456789abcdef0123456789abcdef";
const ORANGE = "fruit:seed_orange_07";

const open = (over: Partial<MatchState> = {}): MatchState => ({
  appleId: APPLE,
  orangeId: ORANGE,
  mutualScore: 0.9,
  toldAt: "2026-12-14T00:00:00Z",
  decisions: { apple: null, orange: null },
  status: "open",
  closedAt: null,
  ...over,
});

/**
 * An in-memory pair. `interfere` runs between a read and the write that
 * follows it, to play the part of another request.
 */
function harness(initial: MatchState | null, interfere: (() => void)[] = []) {
  const box = { state: initial };
  const calls: string[] = [];
  const store: MatchResponseStore = {
    find: (fruitId) => {
      calls.push("find");
      if (!box.state) return Promise.resolve(null);
      const side: FruitType = fruitId === box.state.appleId
        ? "apple"
        : "orange";
      return Promise.resolve({ side, state: structuredClone(box.state) });
    },
    apply: ({ expected, next }) => {
      calls.push("apply");
      interfere.shift()?.();
      const current = box.state!;
      const same = JSON.stringify(current.decisions) ===
          JSON.stringify(expected.decisions) &&
        current.status === expected.status;
      if (!same) return Promise.resolve<MatchWrite>({ kind: "changed" });
      box.state = {
        ...next,
        closedAt: next.status === "open" ? null : "2026-12-14T00:05:00Z",
      };
      return Promise.resolve<MatchWrite>({
        kind: "applied",
        state: structuredClone(box.state),
      });
    },
  };
  return { store, box, calls };
}

Deno.test("an answer is read, decided and stored", async () => {
  const { store, box, calls } = harness(open());
  const result = await respondToMatch(
    { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
    { matches: store },
  );
  assertEquals(calls, ["find", "apply"]);
  assertEquals(result.kind, "ok");
  if (result.kind !== "ok") return;
  assertEquals(result.changed, true);
  assertEquals(result.side, "apple");
  assertEquals(result.match.decisions, { apple: "accepted", orange: null });
  assertEquals(result.match.status, "open");
  assertEquals(box.state!.decisions.apple, "accepted");
});

Deno.test("the second yes returns the pear as it was stored", async () => {
  const { store } = harness(
    open({ decisions: { apple: "accepted", orange: null } }),
  );
  const result = await respondToMatch(
    { fruitId: ORANGE, partnerId: APPLE, decision: "accepted" },
    { matches: store },
  );
  assertEquals(result.kind, "ok");
  if (result.kind !== "ok") return;
  assertEquals(result.side, "orange");
  assertEquals(result.match.status, "paired");
  assertEquals(result.match.closedAt, "2026-12-14T00:05:00Z");
});

Deno.test("two fruits that were not told about each other: not found, nothing written", async () => {
  const { store, calls } = harness(null);
  const result = await respondToMatch(
    { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
    { matches: store },
  );
  assertEquals(result, { kind: "not_found" });
  assertEquals(calls, ["find"]);
});

Deno.test("the same answer again succeeds without writing", async () => {
  const { store, calls } = harness(
    open({ decisions: { apple: "accepted", orange: null } }),
  );
  const result = await respondToMatch(
    { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
    { matches: store },
  );
  assertEquals(result.kind, "ok");
  if (result.kind === "ok") assertEquals(result.changed, false);
  assertEquals(calls, ["find"]);
});

Deno.test("the opposite answer, or an answer to a closed match, is a conflict", async () => {
  const answered = harness(
    open({ decisions: { apple: "accepted", orange: null } }),
  );
  const opposite = await respondToMatch(
    { fruitId: APPLE, partnerId: ORANGE, decision: "declined" },
    { matches: answered.store },
  );
  assertEquals(opposite.kind, "conflict");
  if (opposite.kind === "conflict") {
    assertEquals(opposite.reason, "already_answered");
  }
  assertEquals(answered.calls, ["find"]);

  const closed = harness(open({ status: "withdrawn", closedAt: "x" }));
  const late = await respondToMatch(
    { fruitId: ORANGE, partnerId: APPLE, decision: "accepted" },
    { matches: closed.store },
  );
  assertEquals(late.kind, "conflict");
  if (late.kind === "conflict") {
    assertEquals(late.reason, "closed");
    assertEquals(late.match.status, "withdrawn");
  }
});

Deno.test("the other fruit answers in between: read again, and the two yeses make a pear", async () => {
  // The apple says yes. Before that is stored, the orange's yes lands.
  const { store, box, calls } = harness(open(), [
    () => {
      box.state = {
        ...box.state!,
        decisions: { apple: null, orange: "accepted" },
      };
    },
  ]);
  const result = await respondToMatch(
    { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
    { matches: store },
  );
  assertEquals(calls, ["find", "apply", "find", "apply"]);
  assertEquals(result.kind, "ok");
  if (result.kind !== "ok") return;
  // Decided against the fresh state: not "open with one yes", but a pear.
  assertEquals(result.match.status, "paired");
  assertEquals(result.match.decisions, {
    apple: "accepted",
    orange: "accepted",
  });
});

Deno.test("the match is withdrawn in between: the answer is refused, not forced through", async () => {
  const { store, box } = harness(open(), [
    () => {
      box.state = { ...box.state!, status: "withdrawn", closedAt: "x" };
    },
  ]);
  const result = await respondToMatch(
    { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
    { matches: store },
  );
  assertEquals(result.kind, "conflict");
  if (result.kind === "conflict") assertEquals(result.reason, "closed");
  assertEquals(box.state!.decisions.apple, null);
});

Deno.test("a fruit that is already half of a pear cannot be paired again", async () => {
  const { store } = harness(
    open({ decisions: { apple: "accepted", orange: null } }),
  );
  store.apply = () => Promise.resolve({ kind: "unavailable" });
  const result = await respondToMatch(
    { fruitId: ORANGE, partnerId: APPLE, decision: "accepted" },
    { matches: store },
  );
  assertEquals(result.kind, "conflict");
  if (result.kind === "conflict") assertEquals(result.reason, "unavailable");
});

Deno.test("a match that never stops changing gives up after three tries", async () => {
  const { store, calls } = harness(open());
  store.apply = () => {
    calls.push("apply");
    return Promise.resolve({ kind: "changed" });
  };
  await assertRejects(
    () =>
      respondToMatch(
        { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
        { matches: store },
      ),
    Error,
    "kept changing",
  );
  assertEquals(calls.filter((call) => call === "apply").length, 3);
});

Deno.test("a storage failure propagates so the handler can answer 500", async () => {
  const { store } = harness(open());
  store.find = () => Promise.reject(new Error("db down"));
  await assertRejects(
    () =>
      respondToMatch(
        { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
        { matches: store },
      ),
    Error,
    "db down",
  );
});

// ---------------------------------------------------------------------------
// request parsing
// ---------------------------------------------------------------------------

Deno.test("a well-formed request is turned into an input", () => {
  assertEquals(
    parseRespondRequest({
      fruitId: APPLE,
      partnerId: ORANGE,
      decision: "accept",
    }),
    {
      ok: true,
      input: { fruitId: APPLE, partnerId: ORANGE, decision: "accepted" },
    },
  );
  const declined = parseRespondRequest({
    fruitId: ORANGE,
    partnerId: APPLE,
    decision: "decline",
    extra: "ignored",
  });
  assertEquals(declined.ok && declined.input.decision, "declined");
});

Deno.test("anything else is refused with the reason", () => {
  const bad: [unknown, string][] = [
    [undefined, "JSON object"],
    [null, "JSON object"],
    ["accept", "JSON object"],
    [[APPLE, ORANGE, "accept"], "JSON object"],
    [{}, "fruitId"],
    [
      { fruitId: "apple_0123", partnerId: ORANGE, decision: "accept" },
      "fruitId",
    ],
    [{ fruitId: 7, partnerId: ORANGE, decision: "accept" }, "fruitId"],
    [
      {
        fruitId: `${APPLE}; DROP TABLE fruit`,
        partnerId: ORANGE,
        decision: "accept",
      },
      "fruitId",
    ],
    [
      { fruitId: APPLE, partnerId: "conversation:conv_1", decision: "accept" },
      "partnerId",
    ],
    [{ fruitId: APPLE, partnerId: APPLE, decision: "accept" }, "itself"],
    [{ fruitId: APPLE, partnerId: ORANGE }, "decision"],
    [{ fruitId: APPLE, partnerId: ORANGE, decision: "accepted" }, "decision"],
    [{ fruitId: APPLE, partnerId: ORANGE, decision: "toString" }, "decision"],
    [{ fruitId: APPLE, partnerId: ORANGE, decision: true }, "decision"],
  ];
  for (const [body, expected] of bad) {
    const parsed = parseRespondRequest(body);
    assertEquals(parsed.ok, false, JSON.stringify(body));
    if (!parsed.ok) {
      assertEquals(parsed.details.includes(expected), true, parsed.details);
    }
  }
});
