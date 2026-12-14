import { assertEquals } from "std/assert";
import type { MatchDecision, MatchState, MatchStatus } from "../domain.ts";
import { decide } from "./decision.ts";

const match = (
  apple: MatchDecision | null = null,
  orange: MatchDecision | null = null,
  status: MatchStatus = "open",
): MatchState => ({
  appleId: "fruit:apple_a",
  orangeId: "fruit:orange_o",
  mutualScore: 0.9,
  toldAt: "2026-12-14T00:00:00Z",
  decisions: { apple, orange },
  status,
  closedAt: status === "open" ? null : "2026-12-14T00:01:00Z",
});

Deno.test("a first yes leaves the match open, waiting for the other side", () => {
  const outcome = decide(match(), "apple", "accepted");
  assertEquals(outcome.kind, "apply");
  if (outcome.kind !== "apply") return;
  assertEquals(outcome.next.decisions, { apple: "accepted", orange: null });
  assertEquals(outcome.next.status, "open");
});

Deno.test("a yes from both sides makes a pear, whoever answers second", () => {
  const appleSecond = decide(match(null, "accepted"), "apple", "accepted");
  const orangeSecond = decide(match("accepted", null), "orange", "accepted");
  for (const outcome of [appleSecond, orangeSecond]) {
    assertEquals(outcome.kind, "apply");
    if (outcome.kind !== "apply") continue;
    assertEquals(outcome.next.status, "paired");
    assertEquals(outcome.next.decisions, {
      apple: "accepted",
      orange: "accepted",
    });
  }
});

Deno.test("a single no closes the match, before or after the other's yes", () => {
  const first = decide(match(), "orange", "declined");
  const afterYes = decide(match("accepted", null), "orange", "declined");
  for (const outcome of [first, afterYes]) {
    assertEquals(outcome.kind, "apply");
    if (outcome.kind !== "apply") continue;
    assertEquals(outcome.next.status, "declined");
    assertEquals(outcome.next.decisions.orange, "declined");
  }
  // The yes that was already given is kept as it was said.
  if (afterYes.kind === "apply") {
    assertEquals(afterYes.next.decisions.apple, "accepted");
  }
});

Deno.test("the same answer again changes nothing, open or closed", () => {
  assertEquals(decide(match("accepted"), "apple", "accepted"), {
    kind: "unchanged",
  });
  assertEquals(
    decide(match("accepted", "accepted", "paired"), "orange", "accepted"),
    { kind: "unchanged" },
  );
  assertEquals(
    decide(match("declined", null, "declined"), "apple", "declined"),
    { kind: "unchanged" },
  );
  assertEquals(
    decide(match("accepted", null, "withdrawn"), "apple", "accepted"),
    { kind: "unchanged" },
  );
});

Deno.test("an answer is final: it cannot be turned into the opposite", () => {
  assertEquals(decide(match("accepted"), "apple", "declined"), {
    kind: "rejected",
    reason: "already_answered",
  });
});

Deno.test("a closed match takes no new answer", () => {
  // The other side said no.
  assertEquals(
    decide(match(null, "declined", "declined"), "apple", "accepted"),
    {
      kind: "rejected",
      reason: "closed",
    },
  );
  // The other side became a pear with someone else.
  assertEquals(decide(match(null, null, "withdrawn"), "orange", "accepted"), {
    kind: "rejected",
    reason: "closed",
  });
  // A pear is not undone by a late no.
  assertEquals(
    decide(match("accepted", "accepted", "paired"), "apple", "declined"),
    { kind: "rejected", reason: "closed" },
  );
});

Deno.test("deciding never changes the state it was given", () => {
  const before = match();
  const copy = structuredClone(before);
  decide(before, "apple", "accepted");
  assertEquals(before, copy);
});
